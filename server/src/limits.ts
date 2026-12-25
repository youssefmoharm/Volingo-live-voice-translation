import type { IncomingHttpHeaders } from 'node:http';
import { isIPv6 } from 'node:net';

// The demo has no accounts, so anyone can reach the paid providers through it.
// These limits bound what one visitor can use, and what everyone together can
// use in a day. Counters live in memory: one server process, reset on restart.

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export interface Limit {
  /** Requests one visitor can make in a minute. */
  perMinute: number;
  /** Units one visitor can use in a day. */
  visitorPerDay: number;
  /** Units all visitors together can use in a day. */
  totalPerDay: number;
}

export type LimitName =
  | 'speechToken'
  | 'translate' // unit: one character, see translateUnits()
  | 'voiceMessage' // unit: one started megabyte of audio
  | 'summary'
  | 'ice'
  | 'feedback'
  | 'join'
  | 'lookup';

export type Limits = Record<LimitName, Limit>;

export interface DailyBudgets {
  translateChars: number;
  speechTokens: number;
  voiceMb: number;
}

// Two phones on one Wi-Fi, or many on one mobile network, share an address, so
// the per-visitor numbers leave room for several real conversations.
export function buildLimits(daily: DailyBudgets): Limits {
  return {
    speechToken: { perMinute: 10, visitorPerDay: 60, totalPerDay: daily.speechTokens },
    translate: { perMinute: 60, visitorPerDay: 100_000, totalPerDay: daily.translateChars },
    voiceMessage: { perMinute: 5, visitorPerDay: 30, totalPerDay: daily.voiceMb },
    summary: { perMinute: 4, visitorPerDay: 20, totalPerDay: 200 },
    ice: { perMinute: 20, visitorPerDay: 200, totalPerDay: 3000 },
    feedback: { perMinute: 10, visitorPerDay: 50, totalPerDay: 1000 },
    join: { perMinute: 60, visitorPerDay: 1000, totalPerDay: Infinity },
    lookup: { perMinute: 60, visitorPerDay: 5000, totalPerDay: Infinity },
  };
}

/**
 * What one sentence costs. The prompt and the earlier sentences sent along
 * are paid for too, so a one-letter sentence is not nearly free.
 */
export function translateUnits(
  text: string,
  context: readonly { original: string; translation: string }[] = [],
): number {
  const contextChars = context.reduce((n, t) => n + t.original.length + t.translation.length, 0);
  return 40 + text.length + Math.ceil(contextChars / 20);
}

export type Decision =
  { ok: true } | { ok: false; reason: 'visitor' | 'total'; retryAfterSec: number };

interface Counter {
  used: number;
  resetAt: number;
}

export class UsageLimiter {
  private readonly counters = new Map<string, Counter>();
  private readonly limits: Limits;
  private readonly now: () => number;
  private nextSweep = 0;

  constructor(limits: Limits, now: () => number = Date.now) {
    this.limits = limits;
    this.now = now;
  }

  /** Takes `units` from the visitor's and the shared allowance, or refuses and takes nothing. */
  take(name: LimitName, visitor: string, units = 1): Decision {
    const now = this.now();
    this.sweep(now);
    const limit = this.limits[name];
    const minute = this.counter(`${name}:m:${visitor}`, MINUTE, now);
    const day = this.counter(`${name}:d:${visitor}`, DAY, now);
    const total = this.counter(`${name}:total`, DAY, now);

    const refuse = (reason: 'visitor' | 'total', c: Counter): Decision => ({
      ok: false,
      reason,
      retryAfterSec: Math.max(1, Math.ceil((c.resetAt - now) / 1000)),
    });
    if (day.used + units > limit.visitorPerDay) return refuse('visitor', day);
    if (total.used + units > limit.totalPerDay) return refuse('total', total);
    if (minute.used + 1 > limit.perMinute) return refuse('visitor', minute);

    minute.used += 1;
    day.used += units;
    total.used += units;
    return { ok: true };
  }

  private counter(key: string, windowMs: number, now: number): Counter {
    let c = this.counters.get(key);
    if (!c || c.resetAt <= now) {
      c = { used: 0, resetAt: now + windowMs };
      this.counters.set(key, c);
    }
    return c;
  }

  private sweep(now: number): void {
    if (now < this.nextSweep) return;
    this.nextSweep = now + MINUTE;
    for (const [key, c] of this.counters) if (c.resetAt <= now) this.counters.delete(key);
  }
}

export function refusalMessage(d: Extract<Decision, { ok: false }>): string {
  if (d.reason === 'total')
    return 'This free demo has reached its limit for today. Please come back tomorrow.';
  return d.retryAfterSec <= 60
    ? 'Too many requests. Please wait a minute and try again.'
    : 'You have reached the daily limit of this free demo. Please come back tomorrow.';
}

/**
 * The visitor's address. A header is only read when the host is known to set
 * it itself (config.clientIpHeader); otherwise a visitor could invent one per
 * request and never reach a limit. In a list, the last entry is the one the
 * nearest proxy added.
 */
export function visitorKey(
  headers: IncomingHttpHeaders,
  socketAddress: string,
  header: string | null,
): string {
  const raw = header ? headers[header] : undefined;
  const list = Array.isArray(raw) ? raw.join(',') : raw;
  const fromHeader = list?.split(',').at(-1)?.trim();
  const address = (fromHeader || socketAddress)
    .replace(/^::ffff:/i, '')
    .replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1') // Azure adds the port
    .replace(/^\[(.+)\](:\d+)?$/, '$1');
  return isIPv6(address) ? ipv6Network(address) : address;
}

/** One home or phone owns a whole /64, so that is what counts as one visitor. */
function ipv6Network(address: string): string {
  const [head = '', tail] = address.toLowerCase().split('%')[0]!.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array<string>(zeros).fill('0'), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

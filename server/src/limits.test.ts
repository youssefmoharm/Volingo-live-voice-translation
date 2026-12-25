import { expect, test } from 'vitest';
import { loadConfig } from './config.ts';
import { buildLimits, translateUnits, UsageLimiter, visitorKey } from './limits.ts';

const daily = { translateChars: 400_000, speechTokens: 300, voiceMb: 100 };

test('allowances come back when their window ends', () => {
  let now = 0;
  const limiter = new UsageLimiter(
    { ...buildLimits(daily), ice: { perMinute: 1, visitorPerDay: 2, totalPerDay: 10 } },
    () => now,
  );
  expect(limiter.take('ice', 'a').ok).toBe(true);
  expect(limiter.take('ice', 'a')).toEqual({ ok: false, reason: 'visitor', retryAfterSec: 60 });
  now = 60_000;
  expect(limiter.take('ice', 'a').ok).toBe(true);
  now = 120_000;
  expect(limiter.take('ice', 'a').ok).toBe(false); // daily share used
  now = 24 * 3600_000;
  expect(limiter.take('ice', 'a').ok).toBe(true);
});

test('a refused request takes nothing from the shared budget', () => {
  const limiter = new UsageLimiter({
    ...buildLimits(daily),
    ice: { perMinute: 9, visitorPerDay: 5, totalPerDay: 8 },
  });
  expect(limiter.take('ice', 'a', 6).ok).toBe(false);
  expect(limiter.take('ice', 'a', 4).ok).toBe(true);
  expect(limiter.take('ice', 'b', 4).ok).toBe(true);
  expect(limiter.take('ice', 'c')).toMatchObject({ ok: false, reason: 'total' });
});

test('short sentences and long context are not free', () => {
  expect(translateUnits('a')).toBe(41);
  expect(translateUnits('a', [{ original: 'x'.repeat(200), translation: '' }])).toBe(51);
});

test('visitorKey reads only the configured header, and its last entry', () => {
  const headers = { 'x-forwarded-for': '9.9.9.9, 5.6.7.8:4321', 'x-real-ip': '1.2.3.4' };
  expect(visitorKey(headers, '::ffff:10.0.0.1', null)).toBe('10.0.0.1');
  expect(visitorKey(headers, '10.0.0.1', 'x-real-ip')).toBe('1.2.3.4');
  expect(visitorKey(headers, '10.0.0.1', 'x-forwarded-for')).toBe('5.6.7.8');
  expect(visitorKey({}, '10.0.0.1', 'x-real-ip')).toBe('10.0.0.1');
});

test('every address in one IPv6 /64 is the same visitor', () => {
  const key = (ip: string) => visitorKey({}, ip, null);
  expect(key('2001:db8:1:2:aaaa::1')).toBe(key('2001:0db8:1:2:ffff:1:2:3'));
  expect(key('2001:db8:1:3::1')).not.toBe(key('2001:db8:1:2::1'));
  expect(key('2001:db8::1')).toBe(key('2001:db8:0:0:5::'));
});

test('the address header follows the host, and budgets are validated', () => {
  expect(loadConfig({}).clientIpHeader).toBeNull();
  expect(loadConfig({ RAILWAY_ENVIRONMENT_NAME: 'production' }).clientIpHeader).toBe('x-real-ip');
  expect(loadConfig({ RENDER: 'true' }).clientIpHeader).toBe('cf-connecting-ip');
  expect(loadConfig({ CLIENT_IP_HEADER: 'X-Mine' }).clientIpHeader).toBe('x-mine');
  expect(loadConfig({ DAILY_SPEECH_TOKENS: '0' }).dailyBudgets.speechTokens).toBe(0);
  expect(() => loadConfig({ DAILY_SPEECH_TOKENS: 'lots' })).toThrow('DAILY_SPEECH_TOKENS');
});

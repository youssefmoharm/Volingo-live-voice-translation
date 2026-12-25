import type { Language } from '@volingo/shared';

// Latency samples for the report. Holds timings and language codes only,
// never call content.

export interface LatencySample {
  direction: `${Language}->${Language}`;
  /** End of speech (VAD) to final ASR result on the speaker's phone. */
  asrMs: number;
  /** ASR result on the phone to utterance received by the server (uplink). */
  uplinkMs: number;
  translateMs: number;
  reviewMs: number;
  ttsMs: number;
  /** Server sent the translation to translated audio starting on the listener's phone. */
  deliveryMs: number | null;
  /** End of speech to start of translated audio: the number the assignment asks for. */
  endToEndMs: number | null;
  at: string;
}

export interface Stats {
  samples: number;
  mean: number | null;
  median: number | null;
  p90: number | null;
}

export function summarize(values: number[]): Stats {
  if (values.length === 0) return { samples: 0, mean: null, median: null, p90: null };
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]!;
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  return {
    samples: sorted.length,
    mean: Math.round(mean),
    median: Math.round(
      sorted.length % 2
        ? sorted[(sorted.length - 1) / 2]!
        : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2,
    ),
    p90: Math.round(pick(0.9)),
  };
}

export class LatencyLog {
  private readonly samples: LatencySample[] = [];
  private readonly limit: number;

  constructor(limit = 5000) {
    this.limit = limit;
  }

  add(sample: LatencySample): void {
    this.samples.push(sample);
    if (this.samples.length > this.limit) this.samples.shift();
  }

  all(): readonly LatencySample[] {
    return this.samples;
  }

  report() {
    const byDirection = new Map<string, LatencySample[]>();
    for (const s of this.samples) {
      if (s.endToEndMs === null) continue;
      byDirection.set(s.direction, [...(byDirection.get(s.direction) ?? []), s]);
    }
    return [...byDirection.entries()].map(([direction, list]) => ({
      direction,
      endToEnd: summarize(list.map((s) => s.endToEndMs!)),
      stages: {
        asr: summarize(list.map((s) => s.asrMs)),
        uplink: summarize(list.map((s) => s.uplinkMs)),
        translate: summarize(list.map((s) => s.translateMs)),
        review: summarize(list.map((s) => s.reviewMs)),
        tts: summarize(list.map((s) => s.ttsMs)),
        delivery: summarize(list.flatMap((s) => (s.deliveryMs === null ? [] : [s.deliveryMs]))),
      },
    }));
  }
}

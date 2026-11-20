import type { RunResult, TrafficBucket } from '../../domain/types.js';

type TrafficCounts = Pick<TrafficBucket, 'offered' | 'completed' | 'rejected' | 'failed'>;

export interface TrafficRateWindow extends TrafficBucket {
  readonly sourceStartIndex: number;
  readonly sourceEndIndexExclusive: number;
  readonly durationMs: number;
  readonly rates: TrafficCounts;
}

/** Smallest 1, 2, 5 × 10^n value at least as large as a positive input. */
function niceCeiling(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value));
  for (const factor of [1, 2, 5, 10]) {
    if (factor * power >= value) return factor * power;
  }
  return 10 * power;
}

/** Whole source buckets only: no within-bucket event times are inferred. */
export function trafficPresentation(result: RunResult) {
  const { buckets: sourceBuckets, endMs, bucketWidthMs } = result.traffic;
  const omittedPartialBucket = result.status === 'complete' ? null : sourceBuckets.at(-1) ?? null;
  const eligible = sourceBuckets.length - (omittedPartialBucket ? 1 : 0);
  const rateWindows: TrafficRateWindow[] = [];
  let nominalWindowMs: number | null = null;

  if (eligible > 0) {
    const referenceMs = Math.min(result.config.arrival.horizonMs, endMs) || endMs;
    const size = Math.min(eligible, Math.max(1, Math.ceil(niceCeiling(referenceMs / 5) / bucketWidthMs)));
    nominalWindowMs = size * bucketWidthMs;
    const steps = Math.min(23, eligible - size);
    for (let j = 0; j <= steps; j++) {
      const end = size + (steps === 0 ? 0 : Math.floor(j * (eligible - size) / steps));
      const start = end - size;
      const first = sourceBuckets[start];
      const last = sourceBuckets[end - 1];
      if (!first || !last) throw new Error('Missing traffic window boundary');
      const counts = { offered: 0, completed: 0, rejected: 0, failed: 0 };
      for (const bucket of sourceBuckets.slice(start, end)) {
        counts.offered += bucket.offered;
        counts.completed += bucket.completed;
        counts.rejected += bucket.rejected;
        counts.failed += bucket.failed;
      }
      const durationMs = last.endMs - first.startMs;
      rateWindows.push({
        ...counts, startMs: first.startMs, endMs: last.endMs, durationMs,
        sourceStartIndex: start, sourceEndIndexExclusive: end,
        rates: {
          offered: counts.offered * 1000 / durationMs,
          completed: counts.completed * 1000 / durationMs,
          rejected: counts.rejected * 1000 / durationMs,
          failed: counts.failed * 1000 / durationMs,
        },
      });
    }
  }

  return { sourceBuckets, rateWindows, nominalWindowMs, omittedPartialBucket, isSparse: result.offered <= 4 };
}

/** One shared zero-based scale, independent of the selected visible series. */
export function trafficScale(peak: number, counts: boolean) {
  if (peak === 0) return { ceiling: 1, ticks: counts ? [0, 1] : [0, 0.5, 1] };
  const step = Math.max(counts ? 1 : 0, niceCeiling(peak * 1.1 / 4));
  const ceiling = Math.ceil(peak * 1.1 / step) * step;
  const ticks = Array.from({ length: Math.round(ceiling / step) + 1 }, (_, i) => i * step);
  return { ceiling, ticks };
}

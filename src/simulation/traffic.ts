import { MAX_TRAFFIC_BUCKETS, type TrafficTimeline } from '../domain/types.js';

type Counts = { offered: number; completed: number; rejected: number; failed: number };
const empty = (): Counts => ({ offered: 0, completed: 0, rejected: 0, failed: 0 });

/** Aligned dyadic buckets: merging sums counts, never samples or retains events. */
export class TrafficAccumulator {
  private width = 1;
  private counts: Counts[] = [];
  private lastAtMs = -1;

  private fit(endMs: number): void {
    while (Math.ceil(endMs / this.width) > MAX_TRAFFIC_BUCKETS) {
      const merged: Counts[] = [];
      for (let i = 0; i < this.counts.length; i += 2) {
        const left = this.counts[i];
        const right = this.counts[i + 1];
        if (!left) throw new Error('Missing traffic bucket');
        merged.push({ offered: left.offered + (right?.offered ?? 0), completed: left.completed + (right?.completed ?? 0), rejected: left.rejected + (right?.rejected ?? 0), failed: left.failed + (right?.failed ?? 0) });
      }
      this.counts = merged;
      this.width *= 2;
    }
  }

  record(series: keyof Counts, atMs: number): void {
    // Reserve a representable exclusive end for this integer timestamp.
    if (!Number.isSafeInteger(atMs) || atMs < 0 || atMs >= Number.MAX_SAFE_INTEGER || atMs < this.lastAtMs) throw new RangeError('Invalid traffic timestamp');
    this.fit(atMs + 1);
    const index = Math.floor(atMs / this.width);
    while (this.counts.length <= index) this.counts.push(empty());
    const bucket = this.counts[index];
    if (!bucket || !Number.isSafeInteger(bucket[series] + 1)) throw new RangeError('Traffic count overflow');
    bucket[series]++;
    this.lastAtMs = atMs;
  }

  snapshot(endMs: number): TrafficTimeline {
    if (!Number.isSafeInteger(endMs) || endMs < 0 || endMs <= this.lastAtMs) throw new RangeError('Invalid traffic coverage');
    this.fit(endMs);
    const buckets = Array.from({ length: Math.ceil(endMs / this.width) }, (_, index) => {
      const startMs = index * this.width;
      // Avoid an overflowing addition near the safe-integer boundary.
      const end = endMs - startMs <= this.width ? endMs : startMs + this.width;
      return { startMs, endMs: end, ...(this.counts[index] ?? empty()) };
    });
    return { bucketWidthMs: this.width, endMs, buckets };
  }
}

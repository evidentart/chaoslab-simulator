import type { TrafficBucket, TrafficTimeline } from '../../domain/types.js';

const SPARSE_MAX_REQUESTS = 10;
const SPARSE_MAX_BUCKETS = 32;
const DENSE_MAX_INTERVALS = 24;

export interface TrafficPresentation {
  readonly mode: 'bars' | 'steps';
  readonly sourceBucketsPerInterval: number;
  readonly intervalWidthMs: number;
  readonly buckets: readonly TrafficBucket[];
}

/** Presentation-only exact aggregation. The engine timeline is never mutated. */
export function trafficPresentation(timeline: TrafficTimeline, offered: number): TrafficPresentation {
  const mode = offered <= SPARSE_MAX_REQUESTS && timeline.buckets.length <= SPARSE_MAX_BUCKETS ? 'bars' : 'steps';
  let groupSize = 1;
  if (mode === 'steps') {
    while (Math.ceil(timeline.buckets.length / groupSize) > DENSE_MAX_INTERVALS) groupSize *= 2;
  }
  if (groupSize === 1) return { mode, sourceBucketsPerInterval: 1, intervalWidthMs: timeline.bucketWidthMs, buckets: timeline.buckets };
  const buckets: TrafficBucket[] = [];
  for (let i = 0; i < timeline.buckets.length; i += groupSize) {
    const group = timeline.buckets.slice(i, i + groupSize);
    const first = group[0];
    const last = group[group.length - 1];
    if (!first || !last) throw new Error('Missing source traffic interval');
    buckets.push({
      startMs: first.startMs, endMs: last.endMs,
      offered: group.reduce((sum, bucket) => sum + bucket.offered, 0),
      completed: group.reduce((sum, bucket) => sum + bucket.completed, 0),
      rejected: group.reduce((sum, bucket) => sum + bucket.rejected, 0),
    });
  }
  return { mode, sourceBucketsPerInterval: groupSize, intervalWidthMs: timeline.bucketWidthMs * groupSize, buckets };
}

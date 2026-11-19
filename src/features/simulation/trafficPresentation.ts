import type { TrafficBucket, TrafficTimeline } from '../../domain/types.js';

/** Sum consecutive source buckets; no event times or counts are inferred. */
export function trafficPresentation(timeline: TrafficTimeline) {
  const groupSize = Math.max(1, Math.ceil(timeline.buckets.length / 24));
  const buckets: TrafficBucket[] = [];
  for (let i = 0; i < timeline.buckets.length; i += groupSize) {
    const group = timeline.buckets.slice(i, i + groupSize);
    const first = group[0];
    const last = group[group.length - 1];
    if (!first || !last) continue;
    buckets.push({
      startMs: first.startMs, endMs: last.endMs,
      offered: group.reduce((sum, b) => sum + b.offered, 0),
      completed: group.reduce((sum, b) => sum + b.completed, 0),
      rejected: group.reduce((sum, b) => sum + b.rejected, 0),
    });
  }
  return { buckets, groupSize };
}

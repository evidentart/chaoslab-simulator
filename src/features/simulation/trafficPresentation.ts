import type { TrafficTimeline } from '../../domain/types.js';

/** Select a display without changing the bounded engine timeline. */
export function trafficPresentation(timeline: TrafficTimeline, offered: number) {
  return {
    mode: offered <= 10 && timeline.buckets.length <= 32 ? 'bars' as const : 'steps' as const,
    intervalWidthMs: timeline.bucketWidthMs,
    buckets: timeline.buckets,
  };
}

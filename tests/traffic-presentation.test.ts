import { describe, expect, it } from 'vitest';
import type { TrafficTimeline } from '../src/domain/types.js';
import { trafficPresentation } from '../src/features/simulation/trafficPresentation.js';

function timeline(length: number): TrafficTimeline {
  return { bucketWidthMs: 4, endMs: length * 4 - (length > 0 ? 1 : 0), buckets: Array.from({ length }, (_, i) => ({
    startMs: i * 4, endMs: i === length - 1 ? (i + 1) * 4 - 1 : (i + 1) * 4,
    offered: i % 3, completed: i % 2, rejected: i % 5 === 0 ? 1 : 0,
  })) };
}

describe('traffic chart presentation', () => {
  it('groups adjacent buckets deterministically and conserves all counts', () => {
    const source = timeline(79);
    const before = structuredClone(source);
    const view = trafficPresentation(source);
    expect(view).toEqual(trafficPresentation(source));
    expect(view.groupSize).toBe(4);
    expect(view.buckets).toHaveLength(20);
    expect(view.buckets[0]).toEqual({ startMs: 0, endMs: 16, offered: 3, completed: 2, rejected: 1 });
    expect(view.buckets.at(-1)).toMatchObject({ startMs: 304, endMs: source.endMs });
    for (const key of ['offered', 'completed', 'rejected'] as const) {
      expect(view.buckets.reduce((sum, bucket) => sum + bucket[key], 0)).toBe(source.buckets.reduce((sum, bucket) => sum + bucket[key], 0));
    }
    expect(source).toEqual(before);
  });

  it('preserves empty, sparse, zero and partial intervals', () => {
    expect(trafficPresentation(timeline(0))).toEqual({ buckets: [], groupSize: 1 });
    const sparse = timeline(2);
    expect(trafficPresentation(sparse).buckets).toEqual(sparse.buckets);
    const original = timeline(128);
    const zeros = { ...original, buckets: original.buckets.map((b) => ({ ...b, offered: 0, completed: 0, rejected: 0 })) };
    const view = trafficPresentation(zeros);
    expect(view.buckets.length).toBeLessThanOrEqual(24);
    expect(view.buckets.every((b) => b.offered === 0 && b.completed === 0 && b.rejected === 0)).toBe(true);
    expect(view.buckets.at(-1)?.endMs).toBe(zeros.endMs);
  });
});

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
  it('selects bars at the inclusive sparse thresholds and steps just beyond either threshold', () => {
    expect(trafficPresentation(timeline(32), 10).mode).toBe('bars');
    expect(trafficPresentation(timeline(32), 11).mode).toBe('steps');
    expect(trafficPresentation(timeline(33), 1).mode).toBe('steps');
    expect(trafficPresentation(timeline(0), 0).buckets).toEqual([]);
  });

  it('retains exact source buckets and the shorter final interval', () => {
    const source = timeline(79);
    const before = structuredClone(source);
    const view = trafficPresentation(source, 100);
    expect(view).toMatchObject({ mode: 'steps', intervalWidthMs: 4 });
    expect(view.buckets).toEqual(source.buckets);
    expect(view.buckets.at(-1)).toMatchObject({ startMs: 312, endMs: source.endMs });
    for (const key of ['offered', 'completed', 'rejected'] as const) {
      expect(view.buckets.reduce((sum, bucket) => sum + bucket[key], 0)).toBe(source.buckets.reduce((sum, bucket) => sum + bucket[key], 0));
    }
    expect(source).toEqual(before);
  });

  it('keeps dense output bounded at the engine maximum and does not reaggregate sparse bars', () => {
    const dense = trafficPresentation(timeline(128), 1000);
    expect(dense.buckets).toHaveLength(128);
    const sparse = timeline(32);
    expect(trafficPresentation(sparse, 10).buckets).toEqual(sparse.buckets);
  });
});

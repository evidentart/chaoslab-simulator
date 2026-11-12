import { describe, expect, it } from 'vitest';
import { MinHeap } from '../src/simulation/heap.js';
import { EventScheduler } from '../src/simulation/scheduler.js';

describe('min heap and logical scheduler', () => {
  it('pops values in priority order, including duplicate priorities', () => {
    const heap = new MinHeap<number>((a, b) => a - b);
    for (const value of [7, 2, 9, 2, 1, 8, 4]) heap.push(value);
    expect(Array.from({ length: 7 }, () => heap.pop())).toEqual([1, 2, 2, 4, 7, 8, 9]);
    expect(heap.pop()).toBeUndefined();
  });

  it('maintains priority across every insertion order of a small mixed set', () => {
    function permutations(values: number[]): number[][] {
      if (values.length === 0) return [[]];
      return values.flatMap((value, index) => permutations(values.filter((_, i) => i !== index)).map((rest) => [value, ...rest]));
    }
    for (const order of permutations([1, 2, 3, 4, 5])) {
      const heap = new MinHeap<number>((a, b) => a - b);
      for (const value of order) heap.push(value);
      expect(Array.from({ length: 5 }, () => heap.pop())).toEqual([1, 2, 3, 4, 5]);
    }
  });

  it('orders equal-time events by insertion sequence and advances the clock monotonically', () => {
    const scheduler = new EventScheduler({ maxScheduledEvents: 10, maxPendingEvents: 10 });
    expect(scheduler.schedule({ kind: 'request_arrival', atMs: 5 })).toBeNull();
    expect(scheduler.schedule({ kind: 'request_arrival', atMs: 2 })).toBeNull();
    expect(scheduler.schedule({ kind: 'request_arrival', atMs: 5 })).toBeNull();
    expect(scheduler.schedule({ kind: 'request_arrival', atMs: 5 })).toBeNull();
    expect(scheduler.nowMs).toBe(0);
    expect(scheduler.pop()).toMatchObject({ atMs: 2, sequence: 2, eventId: 'e2' });
    expect(scheduler.nowMs).toBe(2);
    expect([scheduler.pop()?.sequence, scheduler.pop()?.sequence, scheduler.pop()?.sequence]).toEqual([1, 3, 4]);
    expect(scheduler.nowMs).toBe(5);
    expect(scheduler.processedCount).toBe(4);
    expect(() => scheduler.schedule({ kind: 'request_arrival', atMs: 4 })).toThrow(/logical clock/);
    expect(() => scheduler.schedule({ kind: 'request_arrival', atMs: Number.MAX_SAFE_INTEGER + 1 })).toThrow(/safe integer/);
  });

  it('enforces pending and lifetime schedule budgets', () => {
    const scheduler = new EventScheduler({ maxScheduledEvents: 2, maxPendingEvents: 1 });
    expect(scheduler.schedule({ kind: 'request_arrival', atMs: 0 })).toBeNull();
    expect(scheduler.schedule({ kind: 'request_arrival', atMs: 1 })).toBe('max_pending_events');
    scheduler.pop();
    expect(scheduler.schedule({ kind: 'request_arrival', atMs: 1 })).toBeNull();
    expect(scheduler.schedule({ kind: 'request_arrival', atMs: 2 })).toBe('max_scheduled_events');
    expect(scheduler.scheduledCount).toBe(2);
    expect(scheduler.peakPendingCount).toBe(1);
  });
});

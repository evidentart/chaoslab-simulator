import { describe, expect, it, vi } from 'vitest';
import { SimulationEngine, runScenario } from '../src/simulation/engine.js';
import { XorShift32 } from '../src/simulation/prng.js';
import { fixture, stochasticFixture } from './fixture.js';

const checked = { invariantChecks: true, diagnosticLimit: 200 } as const;

describe('two-stage simulation', () => {
  it.each([
    { budget: 100, status: 'complete', reason: null, time: 11, events: 10, completed: 3, unfinished: 0, databaseAccepted: 3 },
    { budget: 5, status: 'truncated', reason: 'max_processed_events', time: 3, events: 5, completed: 0, unfinished: 3, databaseAccepted: 1 },
  ])('reproduces the request-accounting example with event budget $budget', (example) => {
    const result = runScenario(fixture({
      arrival: { horizonMs: 4, gapMs: 1 },
      api: { capacity: 1, queueCapacity: 1, durationMs: 3 },
      database: { capacity: 1, queueCapacity: 1, durationMs: 2 },
      limits: { ...fixture().limits, maxProcessedEvents: example.budget },
    }), checked);
    expect(result).toMatchObject({
      status: example.status, stopReason: example.reason, stopTimeMs: example.time,
      processedEvents: example.events, offered: 4, completed: example.completed,
      rejected: 1, failed: 0, unfinished: example.unfinished,
      api: { accepted: 3 }, database: { accepted: example.databaseAccepted },
      latencyMs: { count: example.completed }, completedWithinWindow: 0,
    });
  });

  it.each([
    { apiCapacity: 3, dbCapacity: 1, queue: 0, partial: false },
    { apiCapacity: 3, dbCapacity: 1, queue: 2, partial: true },
    { apiCapacity: 1, dbCapacity: 3, queue: 0, partial: true },
    { apiCapacity: 1, dbCapacity: 3, queue: 2, partial: false },
  ])('conserves asymmetric capacity: $apiCapacity/$dbCapacity, queue $queue, partial $partial', ({ apiCapacity, dbCapacity, queue, partial }) => {
    const scenario = fixture({
      arrival: { horizonMs: 12, gapMs: 1 },
      api: { capacity: apiCapacity, queueCapacity: queue, durationMs: 3 },
      database: { capacity: dbCapacity, queueCapacity: queue, durationMs: 4 },
      limits: { ...fixture().limits, maxProcessedEvents: partial ? 5 : 100 },
    });
    const result = runScenario(scenario, checked);
    expect(result.status).toBe(partial ? 'truncated' : 'complete');
    expect(result.stopReason).toBe(partial ? 'max_processed_events' : null);
    expect(result.offered).toBe(result.completed + result.rejected + result.failed + result.unfinished);
    if (!partial) expect(result.unfinished).toBe(0);
    for (const stage of ['api', 'database'] as const) {
      expect(result[stage].peakActive).toBeLessThanOrEqual(scenario[stage].capacity);
      expect(result[stage].peakWaiting).toBeLessThanOrEqual(scenario[stage].queueCapacity);
    }
  });

  it('matches a hand-calculated single request and exact stage transitions', () => {
    const result = runScenario(fixture(), checked);
    expect(result.status).toBe('complete');
    expect(result.stopTimeMs).toBe(5);
    expect([result.offered, result.completed, result.rejected, result.unfinished]).toEqual([1, 1, 0, 0]);
    expect(result.latencyMs).toEqual({ count: 1, sum: 5, min: 5, max: 5, mean: 5 });
    expect(result.api.waitMs.mean).toBe(0);
    expect(result.database.waitMs.mean).toBe(0);
    expect(result.diagnosticTransitions.map(({ atMs, to }) => [atMs, to])).toEqual([
      [0, 'created'], [0, 'running_api'], [2, 'running_db'], [5, 'completed'],
    ]);
    expect(result.diagnosticTransitions.at(-1)?.reason).toBe('completed');
    expect(result.api.busySlotMs).toBe(1);
    expect(result.api.utilization).toBe(1);
    expect(result.database.busySlotMs).toBe(0);
    expect(result.windowThroughputPerSecond).toBe(0);
  });

  it('executes an API completion before a tied next arrival', () => {
    const result = runScenario(fixture({
      arrival: { horizonMs: 2, gapMs: 1 },
      api: { capacity: 1, queueCapacity: 0, durationMs: 1 },
      database: { capacity: 1, queueCapacity: 0, durationMs: 1 },
    }), checked);
    expect([result.offered, result.completed, result.rejected]).toEqual([2, 2, 0]);
    expect(result.diagnosticTransitions.filter((entry) => entry.to === 'running_api').map((entry) => entry.atMs)).toEqual([0, 1]);
    expect(result.diagnosticTransitions.filter((entry) => entry.to === 'completed').map((entry) => entry.atMs)).toEqual([2, 3]);
    expect(result.completedWithinWindow).toBe(0);
    expect(result.api.utilization).toBe(1);
    expect(result.database.utilization).toBe(0.5);
  });

  it('uses FIFO API waiting, rejects only on full admission, and integrates queue length', () => {
    const result = runScenario(fixture({
      arrival: { horizonMs: 4, gapMs: 1 },
      api: { capacity: 1, queueCapacity: 1, durationMs: 3 },
      database: { capacity: 1, queueCapacity: 0, durationMs: 1 },
    }), checked);
    expect([result.offered, result.completed, result.rejected, result.unfinished]).toEqual([4, 3, 1, 0]);
    expect(result.api.accepted).toBe(3);
    expect(result.api.rejected).toBe(1);
    expect(result.database.rejected).toBe(0);
    expect(result.diagnosticTransitions.filter((entry) => entry.to === 'running_api').map((entry) => [entry.requestId, entry.atMs])).toEqual([
      ['r1', 0], ['r2', 3], ['r4', 6],
    ]);
    expect(result.diagnosticTransitions.filter((entry) => entry.to === 'rejected')).toEqual([
      { requestId: 'r3', atMs: 2, from: 'created', to: 'rejected', reason: 'api_queue_full' },
    ]);
    expect(result.api.waitMs).toEqual({ count: 3, sum: 5, min: 0, max: 3, mean: 5 / 3 });
    expect(result.api.queueLengthMs).toBe(3);
    expect(result.api.meanQueueLength).toBe(0.75);
    expect(result.api.busySlotMs).toBe(4);
    expect(result.api.utilization).toBe(1);
    expect(result.database.busySlotMs).toBe(1);
    expect(result.database.utilization).toBe(0.25);
    expect(result.completedWithinWindow).toBe(0); // completion exactly at T is outside [0,T)
    expect(result.completionFraction).toBe(0.75);
    expect(result.rejectionFraction).toBe(0.25);
  });

  it('rejects at the database after completed API work and never double-completes', () => {
    const result = runScenario(fixture({
      arrival: { horizonMs: 3, gapMs: 1 },
      api: { capacity: 1, queueCapacity: 0, durationMs: 1 },
      database: { capacity: 1, queueCapacity: 0, durationMs: 5 },
    }), checked);
    expect([result.offered, result.completed, result.rejected, result.unfinished]).toEqual([3, 1, 2, 0]);
    expect(result.api.accepted).toBe(3);
    expect(result.database.accepted).toBe(1);
    expect(result.database.rejected).toBe(2);
    expect(result.database.utilization).toBeCloseTo(2 / 3);
    expect(result.diagnosticTransitions.filter((entry) => entry.to === 'rejected').map((entry) => entry.reason)).toEqual([
      'database_queue_full', 'database_queue_full',
    ]);
    const terminals = result.diagnosticTransitions.filter((entry) => ['completed', 'rejected'].includes(entry.to));
    expect(new Set(terminals.map((entry) => entry.requestId)).size).toBe(result.offered);
    expect(result.latencyMs.count).toBe(1);
    expect(result.latencyMs.mean).toBe(6);
  });

  it('uses FIFO database waiting and stage-specific wait denominators', () => {
    const result = runScenario(fixture({
      arrival: { horizonMs: 3, gapMs: 1 },
      api: { capacity: 1, queueCapacity: 0, durationMs: 1 },
      database: { capacity: 1, queueCapacity: 2, durationMs: 4 },
    }), checked);
    expect(result.diagnosticTransitions.filter((entry) => entry.to === 'running_db').map((entry) => [entry.requestId, entry.atMs])).toEqual([
      ['r1', 1], ['r2', 5], ['r3', 9],
    ]);
    expect(result.database.waitMs).toEqual({ count: 3, sum: 9, min: 0, max: 6, mean: 3 });
    expect(result.database.peakWaiting).toBe(2);
    expect(result.database.queueLengthMs).toBe(1); // r2 waits in [2,3); r3 queues at T
    expect(result.database.meanQueueLength).toBeCloseTo(1 / 3);
    expect(result.status).toBe('complete');
  });

  it('supports parallel capacity without exceeding slots or waiting places', () => {
    const result = runScenario(fixture({
      arrival: { horizonMs: 5, gapMs: 1 },
      api: { capacity: 2, queueCapacity: 1, durationMs: 4 },
      database: { capacity: 2, queueCapacity: 1, durationMs: 1 },
    }), checked);
    expect(result.api.peakActive).toBe(2);
    expect(result.api.peakWaiting).toBe(1);
    expect(result.api.peakActive).toBeLessThanOrEqual(2);
    expect(result.api.peakWaiting).toBeLessThanOrEqual(1);
    expect(result.offered).toBe(result.completed + result.rejected + result.unfinished);
  });

  it('excludes arrivals at T and includes completions at T only in cohort totals', () => {
    const result = runScenario(fixture({
      arrival: { horizonMs: 2, gapMs: 2 },
      api: { capacity: 1, queueCapacity: 0, durationMs: 2 },
      database: { capacity: 1, queueCapacity: 0, durationMs: 1 },
    }), checked);
    expect(result.offered).toBe(1);
    expect(result.completed).toBe(1);
    expect(result.stopTimeMs).toBe(3);
    expect(result.completedWithinWindow).toBe(0);
    expect(result.windowThroughputPerSecond).toBe(0);
    expect(result.api.utilization).toBe(1);
    expect(result.database.utilization).toBe(0);
  });

  it('processes a completion exactly at T+D and stops before the earliest event beyond it', () => {
    const atLimit = runScenario(fixture({
      api: { capacity: 1, queueCapacity: 0, durationMs: 1 },
      database: { capacity: 1, queueCapacity: 0, durationMs: 1 },
      limits: { ...fixture().limits, maxDrainMs: 1 },
    }), checked);
    expect(atLimit.status).toBe('complete');
    expect(atLimit.stopTimeMs).toBe(2);

    const pastLimit = runScenario(fixture({
      limits: { ...fixture().limits, maxDrainMs: 0 },
    }), checked);
    expect(pastLimit.status).toBe('truncated');
    expect(pastLimit.stopReason).toBe('drain_limit');
    expect(pastLimit.stopTimeMs).toBe(1);
    expect(pastLimit.processedEvents).toBe(1);
    expect(pastLimit.unfinished).toBe(1);
    expect(pastLimit.api.busySlotMs).toBe(1);
    expect(pastLimit.api.utilization).toBe(1);
    expect(pastLimit.windowThroughputPerSecond).toBe(0);
  });

  it('finishes an empty heap before T and accounts for the remaining idle window', () => {
    const result = runScenario(fixture({
      arrival: { horizonMs: 10, gapMs: 20 },
      api: { capacity: 1, queueCapacity: 0, durationMs: 1 },
      database: { capacity: 1, queueCapacity: 0, durationMs: 1 },
    }), checked);
    expect(result.status).toBe('complete');
    expect(result.stopTimeMs).toBe(2);
    expect(result.observedUntilMs).toBe(10);
    expect(result.completedWithinWindow).toBe(1);
    expect(result.windowThroughputPerSecond).toBe(100);
    expect(result.api.utilization).toBe(0.1);
    expect(result.database.utilization).toBe(0.1);
  });

  it('returns null for zero denominators in an empty T=0 run', () => {
    const result = runScenario(fixture({ arrival: { horizonMs: 0, gapMs: 1 } }), checked);
    expect(result.status).toBe('complete');
    expect([result.offered, result.completed, result.rejected, result.unfinished]).toEqual([0, 0, 0, 0]);
    expect(result.completionFraction).toBeNull();
    expect(result.rejectionFraction).toBeNull();
    expect(result.windowThroughputPerSecond).toBeNull();
    expect(result.api.utilization).toBeNull();
    expect(result.api.meanQueueLength).toBeNull();
    expect(result.latencyMs.mean).toBeNull();
  });

  it('truncates on each runtime budget and preserves unfinished accounting', () => {
    for (const [limit, expected] of [
      ['maxProcessedEvents', 'max_processed_events'],
      ['maxScheduledEvents', 'max_scheduled_events'],
      ['maxPendingEvents', 'max_pending_events'],
      ['maxRequests', 'max_requests'],
    ] as const) {
      const result = runScenario(fixture({
        arrival: { horizonMs: 3, gapMs: 1 },
        limits: { ...fixture().limits, [limit]: 1 },
      }), checked);
      expect(result.status).toBe('truncated');
      expect(result.stopReason).toBe(expected);
      expect(result.offered).toBe(result.completed + result.rejected + result.unfinished);
      expect(result.unfinished).toBe(1);
      expect(result.observedUntilMs).toBeLessThan(3);
      expect(result.windowThroughputPerSecond).toBeNull();
      expect(result.api.utilization).toBeNull();
      expect(result.api.meanQueueLength).toBeNull();
    }
  });

  it('cancels between bounded steps without reporting a complete window', () => {
    const engine = new SimulationEngine(fixture({ arrival: { horizonMs: 20, gapMs: 1 } }), checked);
    expect(engine.step(1)).toMatchObject({ processed: 1, done: false, lastEvent: { kind: 'request_arrival', atMs: 0 } });
    expect(engine.done).toBe(false);
    engine.cancel();
    engine.cancel();
    const result = engine.result();
    expect(result.status).toBe('cancelled');
    expect(result.stopReason).toBe('cancelled');
    expect([result.offered, result.unfinished, result.processedEvents]).toEqual([1, 1, 1]);
    expect(result.stopTimeMs).toBe(0);
    expect(result.windowThroughputPerSecond).toBeNull();
    expect(result.api.busySlotMs).toBeNull();
  });

  it('finalizes on a one-event batch containing the last completion and ignores later cancellation', () => {
    const engine = new SimulationEngine(fixture(), checked);
    expect(engine.step(1)).toMatchObject({ processed: 1, done: false, lastEvent: { kind: 'request_arrival', atMs: 0 } });
    expect(engine.step(1)).toMatchObject({ processed: 1, done: false, lastEvent: { kind: 'service_completion', serviceId: 'api', atMs: 2 } });
    expect(engine.step(1)).toMatchObject({ processed: 1, done: true, lastEvent: { kind: 'service_completion', serviceId: 'database', atMs: 5 } });
    const completed = engine.result();
    expect(engine.done).toBe(true);
    expect(completed.status).toBe('complete');
    expect(completed.stopReason).toBeNull();
    expect(completed.stopTimeMs).toBe(5);
    expect([completed.offered, completed.completed, completed.rejected, completed.unfinished]).toEqual([1, 1, 0, 0]);
    expect(completed.latencyMs.mean).toBe(5);
    engine.cancel();
    expect(engine.result()).toBe(completed);
    expect(engine.result().status).toBe('complete');
  });

  it('produces the same final result with different step batch sizes', () => {
    const scenario = fixture({
      arrival: { horizonMs: 4, gapMs: 1 },
      api: { capacity: 1, queueCapacity: 1, durationMs: 3 },
      database: { capacity: 1, queueCapacity: 1, durationMs: 2 },
    });
    const run = (batchSize: number) => new SimulationEngine(scenario, checked).runToEnd(batchSize);
    const one = run(1);
    expect(one.status).toBe('complete');
    expect(one.offered).toBe(one.completed + one.rejected);
    expect(run(2)).toEqual(one);
    expect(run(100)).toEqual(one);
  });

  it('produces identical ordered outcomes for repeated runs and bounded diagnostics', () => {
    const scenario = fixture({ arrival: { horizonMs: 20, gapMs: 1 } });
    const first = runScenario(scenario, { invariantChecks: true, diagnosticLimit: 7 });
    const second = runScenario(scenario, { invariantChecks: true, diagnosticLimit: 7 });
    expect(first).toEqual(second);
    expect(first.diagnosticTransitions).toHaveLength(7);
    expect(runScenario(scenario).diagnosticTransitions).toEqual([]);
    expect(first.peakLiveRequests).toBeLessThanOrEqual(scenario.limits.maxRequests);
  });

  it('preserves conservation and resource bounds across a small configuration grid', () => {
    for (const horizonMs of [0, 1, 3, 6]) {
      for (const gapMs of [1, 2]) {
        for (const apiDuration of [1, 3]) {
          for (const dbDuration of [1, 4]) {
            for (const queueCapacity of [0, 1]) {
              const scenario = fixture({
                arrival: { horizonMs, gapMs },
                api: { capacity: 1, queueCapacity, durationMs: apiDuration },
                database: { capacity: 1, queueCapacity, durationMs: dbDuration },
              });
              const result = runScenario(scenario, { invariantChecks: true });
              expect(result.status).toBe('complete');
              expect(result.offered).toBe(horizonMs === 0 ? 0 : Math.floor((horizonMs - 1) / gapMs) + 1);
              expect(result.offered).toBe(result.completed + result.rejected);
              expect(result.unfinished).toBe(0);
              expect(result.api.peakActive).toBeLessThanOrEqual(1);
              expect(result.database.peakActive).toBeLessThanOrEqual(1);
              expect(result.api.peakWaiting).toBeLessThanOrEqual(queueCapacity);
              expect(result.database.peakWaiting).toBeLessThanOrEqual(queueCapacity);
            }
          }
        }
      }
    }
  });
});

describe('M2 stochastic simulation', () => {
  it.each([
    { seed: 1, partial: false }, { seed: 42, partial: false },
    { seed: 1, partial: true }, { seed: 42, partial: true },
  ])('replays mixed inputs with seed $seed and partial $partial', ({ seed, partial }) => {
    const scenario = stochasticFixture({
      seed,
      arrival: { kind: 'fixed', horizonMs: 50, gapMs: 2 },
      api: { capacity: 2, queueCapacity: 2, duration: { kind: 'discrete_uniform', minMs: 2, maxMs: 5 } },
      database: { capacity: 1, queueCapacity: 2, duration: { kind: 'fixed', durationMs: 3 } },
      limits: { ...stochasticFixture().limits, maxProcessedEvents: partial ? 10 : 1_000 },
    });
    const run = (batch: number) => new SimulationEngine(scenario, checked).runToEnd(batch);
    const first = run(1);
    expect(first.status).toBe(partial ? 'truncated' : 'complete');
    expect(first.stopReason).toBe(partial ? 'max_processed_events' : null);
    for (const batch of [1, 7, 1_024]) expect(run(batch), `seed ${seed}, partial ${partial}, batch ${batch}`).toEqual(first);
  });

  it('completes a version 1 zero-horizon run cancelled before its first step', () => {
    const empty = new SimulationEngine(fixture({ arrival: { horizonMs: 0, gapMs: 1 } }), checked);
    empty.cancel();
    expect(empty.done).toBe(true);
    expect(empty.result()).toMatchObject({
      status: 'complete', stopReason: null, stopTimeMs: 0, observedUntilMs: 0,
      scheduledEvents: 0, processedEvents: 0, offered: 0, unfinished: 0,
    });

    const active = new SimulationEngine(fixture(), checked);
    expect(active.step(1)).toMatchObject({ done: false, lastEvent: { kind: 'request_arrival', atMs: 0 } });
    active.cancel();
    expect(active.result()).toMatchObject({ status: 'cancelled', stopReason: 'cancelled', offered: 1, unfinished: 1 });
  });

  it('preserves the simulated M1 result through the version 2 fixed choices', () => {
    const legacy = fixture({ arrival: { horizonMs: 4, gapMs: 1 } });
    const current = stochasticFixture({
      arrival: { kind: 'fixed', horizonMs: 4, gapMs: 1 },
      api: { capacity: legacy.api.capacity, queueCapacity: legacy.api.queueCapacity, duration: { kind: 'fixed', durationMs: legacy.api.durationMs } },
      database: { capacity: legacy.database.capacity, queueCapacity: legacy.database.queueCapacity, duration: { kind: 'fixed', durationMs: legacy.database.durationMs } },
      limits: legacy.limits,
    });
    const { config: legacyConfig, ...legacyResult } = runScenario(legacy, checked);
    const { config: currentConfig, ...currentResult } = runScenario(current, checked);
    expect(legacyConfig.modelVersion).toBe(1);
    expect(currentConfig.modelVersion).toBe(2);
    expect(currentResult).toEqual(legacyResult);
    expect(currentResult.engineVersion).toBe('m3.0.0');
  });

  it('consumes no random words for fixed choices or a zero arrival horizon', () => {
    const spy = vi.spyOn(XorShift32.prototype, 'nextWord');
    try {
      runScenario(fixture());
      runScenario(stochasticFixture({
        arrival: { kind: 'fixed', horizonMs: 3, gapMs: 1 },
        api: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 2 } },
        database: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 3 } },
      }));
      const empty = runScenario(stochasticFixture({ arrival: { kind: 'quantized_exponential', horizonMs: 0, ratePerSecond: 20 } }));
      expect(empty).toMatchObject({ status: 'complete', offered: 0, scheduledEvents: 0, processedEvents: 0 });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('replays exactly across runs and event batch sizes', () => {
    const scenario = stochasticFixture();
    const first = new SimulationEngine(scenario, checked).runToEnd(1);
    expect(first.status).toBe('complete');
    expect(first.offered).toBe(first.completed + first.rejected);
    expect(new SimulationEngine(scenario, checked).runToEnd(1)).toEqual(first);
    expect(new SimulationEngine(scenario, checked).runToEnd(7)).toEqual(first);
    expect(new SimulationEngine(scenario, checked).runToEnd(1_024)).toEqual(first);
  });

  it('uses different arrival sequences for different seeds', () => {
    const a = runScenario(stochasticFixture({ seed: 1, arrival: { kind: 'quantized_exponential', horizonMs: 1_000, ratePerSecond: 20 } }), checked);
    const b = runScenario(stochasticFixture({ seed: 2, arrival: { kind: 'quantized_exponential', horizonMs: 1_000, ratePerSecond: 20 } }), checked);
    const arrivals = (result: typeof a) => result.diagnosticTransitions.filter((entry) => entry.to === 'created').map((entry) => entry.atMs);
    expect(arrivals(a)).not.toEqual(arrivals(b));
    expect(arrivals(a).length).toBeGreaterThan(0);
    expect(arrivals(b).length).toBeGreaterThan(0);
  });

  it('offers identical stochastic traffic despite API rejection or service changes', () => {
    const arrival = { kind: 'quantized_exponential', horizonMs: 100, ratePerSecond: 100 } as const;
    const constrained = runScenario(stochasticFixture({
      arrival,
      api: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 100 } },
      database: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 10 } },
    }), checked);
    const ample = runScenario(stochasticFixture({
      arrival,
      api: { capacity: 100, queueCapacity: 100, duration: { kind: 'discrete_uniform', minMs: 1, maxMs: 2 } },
      database: { capacity: 100, queueCapacity: 100, duration: { kind: 'discrete_uniform', minMs: 1, maxMs: 2 } },
    }), checked);
    const times = (result: typeof constrained) => result.diagnosticTransitions.filter((entry) => entry.to === 'created').map((entry) => entry.atMs);
    expect(constrained.status).toBe('complete');
    expect(ample.status).toBe('complete');
    expect(constrained.rejected).toBeGreaterThan(0);
    expect(ample.rejected).toBe(0);
    expect(constrained.offered).toBe(ample.offered);
    expect(times(constrained)).toEqual(times(ample));
    expect(times(constrained)).toHaveLength(constrained.offered);
  });

  it('samples service only at starts and preserves FIFO waits with variable durations', () => {
    const result = runScenario(stochasticFixture({
      arrival: { kind: 'fixed', horizonMs: 3, gapMs: 1 },
      api: { capacity: 1, queueCapacity: 2, duration: { kind: 'discrete_uniform', minMs: 2, maxMs: 4 } },
      database: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 1 } },
    }), checked);
    expect(result.status).toBe('complete');
    expect(result.diagnosticTransitions.filter((entry) => entry.to === 'running_api').map((entry) => [entry.requestId, entry.atMs])).toEqual([
      ['r1', 0], ['r2', 3], ['r3', 6],
    ]);
    expect(result.diagnosticTransitions.filter((entry) => entry.to === 'completed').map((entry) => [entry.requestId, entry.atMs])).toEqual([
      ['r1', 4], ['r2', 7], ['r3', 11],
    ]);
    expect(result.api.waitMs).toEqual({ count: 3, sum: 6, min: 0, max: 4, mean: 2 });
    expect(result.offered).toBe(result.completed + result.rejected);

    const rejected = runScenario(stochasticFixture({
      arrival: { kind: 'fixed', horizonMs: 4, gapMs: 1 },
      api: { capacity: 1, queueCapacity: 0, duration: { kind: 'discrete_uniform', minMs: 2, maxMs: 4 } },
      database: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 1 } },
    }), checked);
    expect(rejected.diagnosticTransitions.filter((entry) => entry.to === 'rejected').map((entry) => entry.requestId)).toEqual(['r2', 'r3']);
    expect(rejected.diagnosticTransitions.filter((entry) => entry.to === 'running_api').map((entry) => [entry.requestId, entry.atMs])).toEqual([['r1', 0], ['r4', 3]]);
    expect(rejected.diagnosticTransitions.filter((entry) => entry.to === 'completed').map((entry) => [entry.requestId, entry.atMs])).toEqual([['r1', 4], ['r4', 7]]);
  });

  it('samples database duration on FIFO promotion', () => {
    const result = runScenario(stochasticFixture({
      arrival: { kind: 'fixed', horizonMs: 3, gapMs: 1 },
      api: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 1 } },
      database: { capacity: 1, queueCapacity: 2, duration: { kind: 'discrete_uniform', minMs: 3, maxMs: 6 } },
    }), checked);
    expect(result.diagnosticTransitions.filter((entry) => entry.to === 'running_db').map((entry) => [entry.requestId, entry.atMs])).toEqual([
      ['r1', 1], ['r2', 4], ['r3', 9],
    ]);
    expect(result.diagnosticTransitions.filter((entry) => entry.to === 'completed').map((entry) => entry.atMs)).toEqual([4, 9, 15]);
    expect(result.database.waitMs).toEqual({ count: 3, sum: 8, min: 0, max: 6, mean: 8 / 3 });
  });

  it('respects first-arrival, horizon, and drain boundaries', () => {
    const noArrival = stochasticFixture({ arrival: { kind: 'quantized_exponential', horizonMs: 3, ratePerSecond: 20 } });
    const empty = new SimulationEngine(noArrival, checked);
    empty.cancel();
    expect(empty.result()).toMatchObject({ status: 'complete', offered: 0, stopTimeMs: 0, observedUntilMs: 3 });
    const one = stochasticFixture({
      arrival: { kind: 'quantized_exponential', horizonMs: 4, ratePerSecond: 20 },
      api: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 2 } },
      database: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 3 } },
      limits: { ...noArrival.limits, maxDrainMs: 4 },
    });
    expect(runScenario(one, checked)).toMatchObject({ status: 'complete', offered: 1, completed: 1, stopTimeMs: 8, completedWithinWindow: 0 });
    expect(runScenario({ ...one, limits: { ...one.limits, maxDrainMs: 3 } }, checked)).toMatchObject({
      status: 'truncated', stopReason: 'drain_limit', stopTimeMs: 7, offered: 1, unfinished: 1,
    });
  });

  it('preserves conservation under cancellation and request/event budgets', () => {
    const scenario = stochasticFixture({ arrival: { kind: 'quantized_exponential', horizonMs: 200, ratePerSecond: 20 } });
    const engine = new SimulationEngine(scenario, checked);
    expect(engine.step(1)).toMatchObject({ done: false, lastEvent: { kind: 'request_arrival', atMs: 3 } });
    engine.cancel();
    expect(engine.result()).toMatchObject({ status: 'cancelled', stopReason: 'cancelled', offered: 1, unfinished: 1, stopTimeMs: 3 });
    for (const limits of [
      { ...scenario.limits, maxRequests: 2 },
      { ...scenario.limits, maxProcessedEvents: 1 },
    ]) {
      const result = runScenario({ ...scenario, limits }, checked);
      expect(result.status).toBe('truncated');
      expect(result.offered).toBe(result.completed + result.rejected + result.unfinished);
      expect(result.stopReason).toBe(limits.maxRequests === 2 ? 'max_requests' : 'max_processed_events');
    }
  });

  it('truncates coherently when rejection sampling exhausts its draw limit', () => {
    const spy = vi.spyOn(XorShift32.prototype, 'nextWord').mockReturnValue(0xffff_ffff);
    try {
      const engine = new SimulationEngine(stochasticFixture({
        arrival: { kind: 'fixed', horizonMs: 1, gapMs: 1 },
        api: { capacity: 1, queueCapacity: 0, duration: { kind: 'discrete_uniform', minMs: 2, maxMs: 4 } },
        database: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 1 } },
      }), checked);
      expect(engine.step(1)).toMatchObject({ processed: 1, done: true });
      const result = engine.result();
      expect(result).toMatchObject({ status: 'truncated', stopReason: 'sampling_limit', offered: 1, completed: 0, rejected: 0, unfinished: 1, processedEvents: 1, scheduledEvents: 1 });
      expect(result.api.peakActive).toBe(1);
      expect(result.diagnosticTransitions.map((entry) => entry.to)).toEqual(['created', 'running_api']);
      engine.cancel();
      expect(engine.result()).toBe(result);
    } finally {
      spy.mockRestore();
    }
  });

  it('truncates at database handoff when uniform sampling exhausts its draw limit', () => {
    let draws = 0;
    const spy = vi.spyOn(XorShift32.prototype, 'nextWord').mockImplementation(() => {
      draws++;
      return 0xffff_ffff;
    });
    try {
      const engine = new SimulationEngine(stochasticFixture({
        arrival: { kind: 'fixed', horizonMs: 1, gapMs: 1 },
        api: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 1 } },
        database: { capacity: 1, queueCapacity: 0, duration: { kind: 'discrete_uniform', minMs: 2, maxMs: 4 } },
      }), checked);
      expect(engine.step(1)).toMatchObject({ processed: 1, done: false, lastEvent: { kind: 'request_arrival', atMs: 0 } });
      expect(engine.step(1)).toMatchObject({ processed: 1, done: true, lastEvent: { kind: 'service_completion', serviceId: 'api', atMs: 1 } });
      expect(draws).toBe(32);
      const result = engine.result();
      expect(result).toMatchObject({
        status: 'truncated', stopReason: 'sampling_limit', stopTimeMs: 1, observedUntilMs: 1,
        scheduledEvents: 2, processedEvents: 2, offered: 1, completed: 0, rejected: 0, unfinished: 1,
        windowThroughputPerSecond: 0,
      });
      expect(result.offered).toBe(result.completed + result.rejected + result.unfinished);
      expect(result.api.accepted).toBe(1);
      expect(result.database.accepted).toBe(1);
      expect(result.api.busySlotMs).toBe(1);
      expect(result.database.busySlotMs).toBe(0);
      expect(result.latencyMs.count).toBe(0);
      expect(result.diagnosticTransitions.map(({ to }) => to)).toEqual(['created', 'running_api', 'running_db']);
      expect(engine.step(1)).toMatchObject({ processed: 0, done: true, lastEvent: null });
      expect(engine.result()).toBe(result);
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps FIFO promotion and handoff consistent if sampling stops inside a completion', () => {
    let draws = 0;
    const spy = vi.spyOn(XorShift32.prototype, 'nextWord').mockImplementation(() => {
      draws++;
      return draws === 1 ? 0 : 0xffff_ffff;
    });
    try {
      const result = runScenario(stochasticFixture({
        arrival: { kind: 'fixed', horizonMs: 3, gapMs: 1 },
        api: { capacity: 1, queueCapacity: 2, duration: { kind: 'discrete_uniform', minMs: 2, maxMs: 4 } },
        database: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 1 } },
      }), checked);
      expect(draws).toBe(33);
      expect(result).toMatchObject({ status: 'truncated', stopReason: 'sampling_limit', offered: 2, completed: 0, rejected: 0, unfinished: 2, stopTimeMs: 2 });
      expect(result.api.peakActive).toBe(1);
      expect(result.database.peakActive).toBe(1);
      expect(result.diagnosticTransitions.filter((entry) => entry.to === 'running_api').map((entry) => entry.requestId)).toEqual(['r1', 'r2']);
      expect(result.diagnosticTransitions.filter((entry) => entry.to === 'running_db').map((entry) => entry.requestId)).toEqual(['r1']);
      expect(result.offered).toBe(result.completed + result.rejected + result.unfinished);
    } finally {
      spy.mockRestore();
    }
  });

  it('matches arrival-count moments over independent seeded repetitions', () => {
    const repetitions = 256;
    const T = 10_000;
    const q = 20 / 1_000;
    const mean = T * q;
    const variance = T * q * (1 - q);
    const counts: number[] = [];
    for (let seed = 1; seed <= repetitions; seed++) {
      const result = runScenario(stochasticFixture({
        seed,
        arrival: { kind: 'quantized_exponential', horizonMs: T, ratePerSecond: 20 },
        limits: { ...stochasticFixture().limits, maxProcessedEvents: 2_000, maxScheduledEvents: 2_000, maxRequests: 500 },
      }));
      expect(result.status).toBe('complete');
      counts.push(result.offered);
    }
    const observedMean = counts.reduce((sum, value) => sum + value, 0) / repetitions;
    const observedVariance = counts.reduce((sum, value) => sum + (value - observedMean) ** 2, 0) / (repetitions - 1);
    expect(Math.abs(observedMean - mean)).toBeLessThan(6 * Math.sqrt(variance / repetitions));
    expect(Math.abs(observedVariance - variance)).toBeLessThan(6 * variance * Math.sqrt(2 / (repetitions - 1)));
  });
});

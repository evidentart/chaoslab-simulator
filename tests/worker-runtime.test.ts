import { describe, expect, it, vi } from 'vitest';
import { ENGINE_VERSION } from '../src/domain/config.js';
import { PROTOCOL_VERSION, requestSchema, responseSchema, type WorkerRequest, type WorkerResponse } from '../src/application/worker-protocol.js';
import { SimulationEngine, runScenario } from '../src/simulation/engine.js';
import { XorShift32 } from '../src/simulation/prng.js';
import { WorkerRuntime, type WorkerScheduler } from '../src/infrastructure/worker/runtime.js';
import { fixture, outageFixture, stochasticFixture } from './fixture.js';

class Scheduler implements WorkerScheduler {
  private next = 1;
  readonly tasks = new Map<number, () => void>();
  time = 0;
  schedule(callback: () => void): number { const id = this.next++; this.tasks.set(id, callback); return id; }
  cancel(handle: number): void { this.tasks.delete(handle); }
  now(): number { return this.time; }
  tick(): void { const entry = this.tasks.entries().next().value; if (entry === undefined) throw new Error('No task'); this.tasks.delete(entry[0]); entry[1](); }
  drain(): void { while (this.tasks.size > 0) this.tick(); }
}
function start(config: unknown, runId = 1): unknown {
  return { protocolVersion: PROTOCOL_VERSION, type: 'start', runId, config, engineVersion: ENGINE_VERSION };
}
const cancel = (runId = 1): WorkerRequest => ({ protocolVersion: PROTOCOL_VERSION, type: 'cancel', runId });
function harness() {
  const scheduler = new Scheduler();
  const messages: WorkerResponse[] = [];
  const runtime = new WorkerRuntime(scheduler, (message) => { messages.push(structuredClone(message)); });
  return { scheduler, messages, runtime };
}

describe('worker protocol', () => {
  it('rejects completion fractions inconsistent with request counts', () => {
    const result = runScenario(fixture());
    const response = { protocolVersion: 1, runId: 1, type: 'finished', result: { ...result, completionFraction: 2 } };
    expect(responseSchema.safeParse(response).success).toBe(false);
  });
  it('validates all outcome fractions against engine counts, including zero and partial runs', () => {
    const cancelled = new SimulationEngine(outageFixture());
    cancelled.step(5); cancelled.cancel();
    const truncated = runScenario(fixture({ arrival: { horizonMs: 10, gapMs: 1 }, limits: { ...fixture().limits, maxProcessedEvents: 1 } }));
    const empty = runScenario(fixture({ arrival: { horizonMs: 0, gapMs: 1 } }));
    const results = [runScenario(fixture()), runScenario(stochasticFixture()), runScenario(outageFixture()), cancelled.result(), truncated, empty];
    expect(cancelled.result().status).toBe('cancelled');
    expect(truncated.status).toBe('truncated');
    expect(empty).toMatchObject({ offered: 0, completionFraction: null, rejectionFraction: null, failureFraction: null });
    for (const result of results) {
      const response = { protocolVersion: 1, runId: 1, type: 'finished', result };
      expect(responseSchema.safeParse(response).success).toBe(true);
      for (const key of ['completionFraction', 'rejectionFraction', 'failureFraction'] as const) {
        for (const invalid of [2, -1, NaN, Infinity, -Infinity, '0', undefined, result.offered === 0 ? 0 : null, result[key] === 0.5 ? 0.25 : 0.5]) {
          expect(responseSchema.safeParse({ ...response, result: { ...result, [key]: invalid } }).success, `${result.status} ${key}: ${String(invalid)}`).toBe(false);
        }
      }
    }
  });
  it('rejects inconsistent failure totals, outage observations, and downtime', () => {
    const result = runScenario(outageFixture());
    const response = { protocolVersion: 1, runId: 1, type: 'finished', result };
    expect(responseSchema.safeParse(response).success).toBe(true);
    const invalid = [
      { ...result, failed: result.failed + 1 },
      { ...result, failureFraction: 0 },
      { ...result, database: { ...result.database, failedActive: 0 } },
      { ...result, database: { ...result.database, rejectedUnavailable: result.database.rejected + 1 } },
      { ...result, database: { ...result.database, outage: null } },
      { ...result, database: { ...result.database, outage: { ...result.database.outage, failedAtMs: 4 } } },
      { ...result, database: { ...result.database, outage: { ...result.database.outage, recoveredAtMs: null } } },
      { ...result, database: { ...result.database, outage: { ...result.database.outage, windowDowntimeMs: 4 } } },
      { ...result, api: { ...result.api, outage: { failedAtMs: 0, recoveredAtMs: 1, windowDowntimeMs: 1 } } },
      { ...result, traffic: { ...result.traffic, buckets: result.traffic.buckets.map((b) => ({ ...b, failed: 0 })) } },
    ];
    for (const candidate of invalid) expect(responseSchema.safeParse({ ...response, result: candidate }).success).toBe(false);
    const engine = new SimulationEngine(outageFixture()); engine.cancel();
    const partial = engine.result();
    expect(responseSchema.safeParse({ ...response, result: { ...partial, database: { ...partial.database,
      outage: { failedAtMs: 3, recoveredAtMs: 6, windowDowntimeMs: null } } } }).success).toBe(false);
  });
  it('accepts fixed and stochastic scenarios and rejects malformed or unsupported messages', () => {
    expect(requestSchema.safeParse(start(fixture())).success).toBe(true);
    expect(requestSchema.safeParse(start(stochasticFixture())).success).toBe(true);
    expect(requestSchema.safeParse({ protocolVersion: PROTOCOL_VERSION, type: 'start', runId: 1, config: fixture(), engineVersion: 'm2.0.0' }).success).toBe(false);
    expect(requestSchema.safeParse({ ...cancel(), protocolVersion: 2 }).success).toBe(false);
    expect(requestSchema.safeParse({ ...cancel(), runId: Number.MAX_SAFE_INTEGER + 1 }).success).toBe(false);
    expect(requestSchema.safeParse(start({ ...fixture(), seed: 0 })).success).toBe(false);
    expect(requestSchema.safeParse(start({ ...fixture(), limits: { ...fixture().limits, maxRequests: 10_001 } })).success).toBe(false);
    expect(responseSchema.safeParse({ ...cancel(), type: 'progress', nowMs: NaN, processedEvents: 1 }).success).toBe(false);
    expect(responseSchema.safeParse({ ...cancel(), type: 'error', code: 'execution_error', message: 'x'.repeat(201) }).success).toBe(false);
  });

  it('validates results, including status, conservation, diagnostics and configuration', () => {
    const result = runScenario(fixture());
    const response = { protocolVersion: 1, runId: 1, type: 'finished', result };
    expect(responseSchema.safeParse(response).success).toBe(true);
    expect(responseSchema.safeParse({ ...response, result: { ...result, unfinished: 1 } }).success).toBe(false);
    expect(responseSchema.safeParse({ ...response, result: { ...result, stopReason: 'drain_limit' } }).success).toBe(false);
    expect(responseSchema.safeParse({ ...response, result: { ...result, diagnosticTransitions: [{}] } }).success).toBe(false);
    expect(responseSchema.safeParse({ ...response, result: { ...result, traffic: { ...result.traffic, buckets: [] } } }).success).toBe(false);
    expect(responseSchema.safeParse({ ...response, result: { ...result, traffic: { ...result.traffic, bucketWidthMs: 3 } } }).success).toBe(false);
    expect(responseSchema.safeParse({ ...response, result: { ...result, traffic: { ...result.traffic, endMs: result.traffic.endMs + 1 } } }).success).toBe(false);
    const buckets = result.traffic.buckets.map((b) => ({ ...b }));
    if (!buckets[0]) throw new Error('Missing test bucket');
    buckets[0].offered++;
    expect(responseSchema.safeParse({ ...response, result: { ...result, traffic: { ...result.traffic, buckets } } }).success).toBe(false);
    expect(responseSchema.safeParse({ ...response, result: { ...result, traffic: { ...result.traffic, buckets: Array(129).fill(result.traffic.buckets[0]) } } }).success).toBe(false);
  });
});

describe('scheduled worker runtime', () => {
  it.each([fixture(), stochasticFixture(), stochasticFixture({ arrival: { kind: 'phased', horizonMs: 100, phases: [{ startMs: 0, gapMs: 10 }, { startMs: 40, gapMs: 1 }, { startMs: 70, gapMs: 20 }] } }), fixture({ arrival: { horizonMs: 0, gapMs: 1 } }),
    outageFixture(), outageFixture({ outages: { api: { failureAtMs: 3, recoveryAtMs: 6 }, database: { failureAtMs: 3, recoveryAtMs: 6 } } }),
    outageFixture({ ...stochasticFixture(), modelVersion: 3, outages: { api: { failureAtMs: 50, recoveryAtMs: 100 }, database: null } }),
  ])('matches the direct engine and repeats exactly', (config) => {
    const execute = () => {
      const { scheduler, runtime, messages } = harness();
      runtime.receive(start(config));
      expect(messages[0]?.type).toBe('started');
      scheduler.drain();
      expect(scheduler.tasks.size).toBe(0);
      const finished = messages.find((message) => message.type === 'finished');
      expect(finished?.type).toBe('finished');
      return finished?.type === 'finished' ? finished.result : undefined;
    };
    expect(execute()).toEqual(runScenario(config));
    expect(execute()).toEqual(execute());
  });

  it('cancels an outage run between chunks with the direct engine partial result', () => {
    const config = outageFixture({ arrival: { kind: 'fixed', horizonMs: 1000, gapMs: 1 },
      outages: { api: null, database: { failureAtMs: 10, recoveryAtMs: 900 } } });
    const engine = new SimulationEngine(config); engine.step(256); engine.cancel();
    expect(engine.result().failed).toBeGreaterThan(0);
    expect(engine.result().database.outage?.recoveredAtMs).toBeNull();
    const { runtime, scheduler, messages } = harness();
    runtime.receive(start(config)); scheduler.tick(); runtime.receive(cancel());
    expect(messages.at(-1)).toEqual({ protocolVersion: 1, runId: 1, type: 'finished', result: engine.result() });
    expect(responseSchema.safeParse(messages.at(-1)).success).toBe(true);
    expect(scheduler.tasks.size).toBe(0);
  });

  it.each(['maxPendingEvents', 'maxScheduledEvents', 'maxProcessedEvents', 'maxRequests'] as const)('preserves %s for outage runs', (limit) => {
    const config = outageFixture(); config.limits[limit] = 1;
    const { runtime, scheduler, messages } = harness();
    runtime.receive(start(config)); scheduler.drain();
    expect(messages.at(-1)).toEqual({ protocolVersion: 1, runId: 1, type: 'finished', result: runScenario(config) });
    expect(responseSchema.safeParse(messages.at(-1)).success).toBe(true);
  });

  it.each([
    ['maxProcessedEvents', 'max_processed_events'], ['maxScheduledEvents', 'max_scheduled_events'],
    ['maxPendingEvents', 'max_pending_events'], ['maxRequests', 'max_requests'],
  ] as const)('preserves %s truncation and accounting', (key, reason) => {
    const config = fixture({ arrival: { horizonMs: 20, gapMs: 1 }, limits: { ...fixture().limits, [key]: 1 } });
    const { scheduler, runtime, messages } = harness();
    runtime.receive(start(config)); scheduler.drain();
    const last = messages.at(-1);
    expect(last?.type).toBe('finished');
    if (last?.type !== 'finished') throw new Error('Missing result');
    expect(last.result).toEqual(runScenario(config));
    expect(last.result).toMatchObject({ status: 'truncated', stopReason: reason });
    expect(responseSchema.safeParse(last).success).toBe(true);
    expect(last.result.offered).toBe(last.result.completed + last.result.rejected + last.result.unfinished);
  });

  it('yields, reports bounded progress, and cancels between batches', () => {
    const config = fixture({ arrival: { horizonMs: 1000, gapMs: 1 }, limits: { maxDrainMs: 20, maxRequests: 2000, maxProcessedEvents: 5000, maxScheduledEvents: 5000, maxPendingEvents: 100 } });
    const { scheduler, runtime, messages } = harness();
    runtime.receive(start(config));
    scheduler.time = 100; scheduler.tick();
    expect(messages.at(-1)).toMatchObject({ type: 'progress', processedEvents: 256 });
    scheduler.time = 150; scheduler.tick();
    expect(messages.filter((message) => message.type === 'progress')).toHaveLength(1);
    runtime.receive(cancel(99));
    expect(scheduler.tasks.size).toBe(1);
    runtime.receive(cancel()); runtime.receive(cancel());
    expect(scheduler.tasks.size).toBe(0);
    expect(messages.filter((message) => message.type === 'finished')).toHaveLength(1);
    expect(messages.at(-1)).toMatchObject({ type: 'finished', result: { status: 'cancelled', stopReason: 'cancelled' } });
    expect(responseSchema.safeParse(messages.at(-1)).success).toBe(true);
  });

  it('preserves a completed result when cancellation arrives after the last batch', () => {
    const { scheduler, runtime, messages } = harness();
    runtime.receive(start(fixture())); scheduler.drain(); runtime.receive(cancel());
    expect(messages.filter((message) => message.type === 'finished')).toHaveLength(1);
    expect(messages.at(-1)).toMatchObject({ type: 'finished', result: { status: 'complete' } });
  });

  it('preserves the engine result for cancellation before the first batch, including an empty run', () => {
    for (const config of [fixture(), fixture({ arrival: { horizonMs: 0, gapMs: 1 } })]) {
      const { scheduler, runtime, messages } = harness();
      const engine = new SimulationEngine(config); engine.cancel();
      runtime.receive(start(config)); runtime.receive(cancel());
      expect(messages.at(-1)).toMatchObject({ type: 'finished', result: engine.result() });
      expect(scheduler.tasks.size).toBe(0);
    }
  });

  it('preserves the drain-limit result and releases scheduled work on disposal', () => {
    const config = fixture({ limits: { ...fixture().limits, maxDrainMs: 0 } });
    const first = harness(); first.runtime.receive(start(config)); first.scheduler.drain();
    expect(first.messages.at(-1)).toMatchObject({ type: 'finished', result: { status: 'truncated', stopReason: 'drain_limit' } });
    expect(first.messages.at(-1)).toMatchObject({ result: runScenario(config) });
    const second = harness(); second.runtime.receive(start(config)); second.runtime.dispose(); second.scheduler.drain();
    expect(second.messages.map((message) => message.type)).toEqual(['started']);
  });

  it('surfaces a terminal message delivery failure to the worker error handler', () => {
    const scheduler = new Scheduler();
    const runtime = new WorkerRuntime(scheduler, (message) => { if (message.type === 'finished') throw new Error('clone detail'); });
    runtime.receive(start(fixture()));
    expect(() => scheduler.drain()).toThrow('Worker response delivery failed');
    expect(scheduler.tasks.size).toBe(0);
  });

  it('transports a genuine sampling-limit result without fallback samples', () => {
    const config = stochasticFixture({
      arrival: { kind: 'fixed', horizonMs: 1, gapMs: 1 },
      api: { capacity: 1, queueCapacity: 0, duration: { kind: 'discrete_uniform', minMs: 2, maxMs: 4 } },
    });
    const spy = vi.spyOn(XorShift32.prototype, 'nextWord').mockReturnValue(0xffff_ffff);
    try {
      const { scheduler, runtime, messages } = harness();
      runtime.receive(start(config)); scheduler.drain();
      expect(messages.at(-1)).toMatchObject({ type: 'finished', result: { status: 'truncated', stopReason: 'sampling_limit', unfinished: 1 } });
      expect(responseSchema.safeParse(messages.at(-1)).success).toBe(true);
    } finally { spy.mockRestore(); }
  });

  it('reports safe validation, protocol and execution failures once', () => {
    const invalid = harness(); invalid.runtime.receive(start({ ...fixture(), seed: 0 }));
    expect(invalid.messages).toMatchObject([{ type: 'error', code: 'validation_error' }]);
    const wrongVersion = harness(); wrongVersion.runtime.receive({ ...cancel(), protocolVersion: 2 });
    expect(wrongVersion.messages).toMatchObject([{ type: 'error', code: 'protocol_error' }]);
    const failure = harness();
    const spy = vi.spyOn(SimulationEngine.prototype, 'step').mockImplementation(() => { throw new Error('secret internal detail'); });
    try {
      failure.runtime.receive(start(fixture())); failure.scheduler.drain(); failure.runtime.receive(cancel());
      expect(failure.messages).toMatchObject([{ type: 'started' }, { type: 'error', code: 'execution_error' }]);
      expect(JSON.stringify(failure.messages)).not.toContain('secret');
    } finally { spy.mockRestore(); }
  });
});

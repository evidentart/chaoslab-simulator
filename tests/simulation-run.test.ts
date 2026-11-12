import { describe, expect, it } from 'vitest';
import { SimulationRunController, type RunCallbacks, type RunTimers, type RunTransport } from '../src/application/simulation-run.js';
import { PROTOCOL_VERSION, type WorkerRequest } from '../src/application/worker-protocol.js';
import { runScenario } from '../src/simulation/engine.js';
import { WorkerRuntime } from '../src/infrastructure/worker/runtime.js';
import { fixture, stochasticFixture } from './fixture.js';

class Timers implements RunTimers {
  next = 1;
  tasks = new Map<number, { callback: () => void; delay: number }>();
  schedule(callback: () => void, delay: number): number { const id = this.next++; this.tasks.set(id, { callback, delay }); return id; }
  cancel(handle: number): void { this.tasks.delete(handle); }
  fire(delay: number): void {
    const entry = [...this.tasks.entries()].find(([, task]) => task.delay === delay);
    if (!entry) throw new Error('No matching timer');
    this.tasks.delete(entry[0]); entry[1].callback();
  }
}
class FakeTransport implements RunTransport {
  readonly messages: WorkerRequest[] = [];
  terminated = 0;
  failPost = false;
  constructor(readonly callbacks: RunCallbacks) {}
  post(message: WorkerRequest): void { if (this.failPost) throw new Error('private detail'); this.messages.push(message); }
  terminate(): void { this.terminated++; }
  emit(data: unknown): void { this.callbacks.message(data); }
}
function harness() {
  const workers: FakeTransport[] = [];
  const timers = new Timers();
  const controller = new SimulationRunController((callbacks) => { const worker = new FakeTransport(callbacks); workers.push(worker); return worker; }, timers);
  return { controller, workers, timers };
}
const envelope = (type: string, runId = 1) => ({ type, runId, protocolVersion: PROTOCOL_VERSION });

describe('simulation run controller', () => {
  it('starts only on command, validates input, tracks progress and accepts the genuine result once', () => {
    const { controller, workers, timers } = harness();
    const statuses: string[] = [];
    const unsubscribe = controller.subscribe((state) => statuses.push(state.status));
    expect(workers).toHaveLength(0);
    expect(controller.start({ ...fixture(), seed: 0 })).toBe(false);
    expect(controller.getState().error?.code).toBe('validation_error');
    expect(controller.start(fixture())).toBe(true);
    const worker = workers[0]; if (!worker) throw new Error('Missing worker');
    expect(controller.start(fixture())).toBe(false);
    expect(worker.messages[0]).toMatchObject({ type: 'start', runId: 1 });
    worker.emit(envelope('started'));
    worker.emit({ ...envelope('progress'), processedEvents: 2, nowMs: 2 });
    worker.emit({ ...envelope('progress'), processedEvents: 2, nowMs: 2 });
    worker.emit({ ...envelope('progress'), processedEvents: 1, nowMs: 1 });
    expect(statuses).toEqual(['error', 'starting', 'running', 'running']);
    const result = runScenario(fixture());
    worker.emit({ ...envelope('finished'), result });
    worker.emit({ ...envelope('finished'), result });
    expect(controller.getState()).toMatchObject({ status: 'complete', result });
    expect(worker.terminated).toBe(1);
    expect(timers.tasks.size).toBe(0);
    unsubscribe();
  });

  it('rejects malformed responses and mismatched config without retaining a result', () => {
    const first = harness(); first.controller.start(fixture());
    first.workers[0]?.emit({ ...envelope('started'), protocolVersion: 2 });
    expect(first.controller.getState()).toMatchObject({ status: 'error', error: { code: 'protocol_error' }, result: null });
    const second = harness(); second.controller.start(fixture()); second.workers[0]?.emit(envelope('started'));
    second.workers[0]?.emit({ ...envelope('finished'), result: runScenario(fixture({ seed: 2 })) });
    expect(second.controller.getState()).toMatchObject({ status: 'error', error: { code: 'protocol_error' }, result: null });
  });

  it('ignores stale callbacks and stale run IDs after reset and restart', () => {
    const { controller, workers } = harness();
    controller.start(fixture()); const old = workers[0];
    controller.reset(); expect(old?.terminated).toBe(1);
    controller.start(fixture()); const current = workers[1];
    old?.emit(envelope('started')); old?.callbacks.failure();
    current?.emit(envelope('started', 1));
    expect(controller.getState().status).toBe('starting');
    current?.emit(envelope('started', 2));
    expect(controller.getState()).toMatchObject({ status: 'running', runId: 2 });
  });

  it('accepts a real truncated result and handles cancellation completion races', () => {
    const config = fixture({ arrival: { horizonMs: 10, gapMs: 1 }, limits: { ...fixture().limits, maxProcessedEvents: 1 } });
    const { controller, workers } = harness(); controller.start(config);
    workers[0]?.emit(envelope('started')); controller.cancel(); controller.cancel();
    expect(workers[0]?.messages.filter((message) => message.type === 'cancel')).toHaveLength(1);
    const result = runScenario(config);
    workers[0]?.emit({ ...envelope('finished'), result });
    expect(controller.getState()).toMatchObject({ status: 'truncated', result: { stopReason: 'max_processed_events' } });
    const race = harness(); race.controller.start(fixture()); race.controller.cancel();
    race.workers[0]?.emit(envelope('started'));
    race.workers[0]?.emit({ ...envelope('finished'), result: runScenario(fixture()) });
    expect(race.controller.getState().status).toBe('complete');
  });

  it.each([[30_000, 'execution_timeout'], [2_000, 'cancel_timeout']] as const)('terminates on timeout %i without inventing a result', (delay, code) => {
    const { controller, workers, timers } = harness(); controller.start(fixture());
    if (delay === 2_000) controller.cancel();
    timers.fire(delay);
    expect(controller.getState()).toMatchObject({ status: 'error', result: null, error: { code } });
    expect(workers[0]?.terminated).toBe(1);
    expect(timers.tasks.size).toBe(0);
  });

  it('handles worker and posting failures safely and disposes listeners and timers', () => {
    const { controller, workers, timers } = harness();
    controller.start(fixture()); const worker = workers[0]; if (!worker) throw new Error('Missing worker');
    worker.failPost = true; controller.cancel();
    expect(controller.getState().error?.message).not.toContain('private');
    expect(worker.terminated).toBe(1);
    controller.reset(); controller.start(fixture());
    let updates = 0; controller.subscribe(() => { updates++; });
    controller.dispose(); controller.dispose(); workers[1]?.emit(envelope('started', 2));
    expect(updates).toBe(0); expect(timers.tasks.size).toBe(0);
    expect(workers[1]?.terminated).toBe(1); expect(controller.start(fixture())).toBe(false);
  });

  it('does not leak a timer when a subscriber resets during cancellation', () => {
    const { controller, workers, timers } = harness();
    controller.start(fixture());
    controller.subscribe((state) => { if (state.status === 'cancelling') controller.reset(); });
    controller.cancel();
    expect(controller.getState().status).toBe('idle');
    expect(workers[0]?.terminated).toBe(1);
    expect(timers.tasks.size).toBe(0);
  });

  it('does not expose worker-supplied exception details', () => {
    const { controller, workers } = harness(); controller.start(fixture());
    workers[0]?.emit({ ...envelope('error'), code: 'execution_error', message: 'private exception details' });
    expect(controller.getState().error).toEqual({ code: 'execution_error', message: 'Simulation execution failed.' });
  });

  it.each([fixture(), stochasticFixture()])('delivers a scheduled engine result through the full controller boundary', (config) => {
    const workerTimers = new Timers(); const controllerTimers = new Timers();
    const controller = new SimulationRunController((callbacks) => {
      const runtime = new WorkerRuntime({
        schedule: (callback, delay) => workerTimers.schedule(callback, delay),
        cancel: (handle) => workerTimers.cancel(handle),
        now: () => 0,
      }, (message) => callbacks.message(structuredClone(message)));
      return { post: (message) => runtime.receive(structuredClone(message)), terminate: () => runtime.dispose() };
    }, controllerTimers);
    expect(controller.start(config)).toBe(true);
    while (workerTimers.tasks.size > 0) workerTimers.fire(0);
    expect(controller.getState()).toMatchObject({ status: 'complete', result: runScenario(config) });
    expect(controllerTimers.tasks.size).toBe(0);
  });
});

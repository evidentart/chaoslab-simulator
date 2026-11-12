import { ENGINE_VERSION, type ScenarioConfig } from '../domain/config.js';
import type { RunResult } from '../domain/types.js';
import { browserScenarioSchema, PROTOCOL_VERSION, responseSchema, runIdSchema, type WorkerRequest } from './worker-protocol.js';

export interface RunTransport {
  post(message: WorkerRequest): void;
  terminate(): void;
}
export interface RunCallbacks {
  message(data: unknown): void;
  failure(): void;
}
export type TransportFactory = (callbacks: RunCallbacks) => RunTransport;
export interface RunTimers {
  schedule(callback: () => void, delayMs: number): number;
  cancel(handle: number): void;
}
export type RunStatus = 'idle' | 'starting' | 'running' | 'cancelling' | 'complete' | 'truncated' | 'cancelled' | 'error';
export interface RunState {
  readonly status: RunStatus;
  readonly runId: number | null;
  readonly config: ScenarioConfig | null;
  readonly processedEvents: number;
  readonly nowMs: number;
  readonly result: RunResult | null;
  readonly error: { readonly code: string; readonly message: string } | null;
}

const idle = (): RunState => ({ status: 'idle', runId: null, config: null, processedEvents: 0, nowMs: 0, result: null, error: null });
const active = (status: RunStatus): boolean => status === 'starting' || status === 'running' || status === 'cancelling';

/** Constructing or subscribing never starts a run; callers explicitly invoke start. */
export class SimulationRunController {
  private state: RunState = idle();
  private transport: RunTransport | null = null;
  private timer: number | null = null;
  private sequence = 0;
  private disposed = false;
  private readonly listeners = new Set<(state: RunState) => void>();

  constructor(private readonly createTransport: TransportFactory, private readonly timers: RunTimers) {}
  getState(): RunState { return this.state; }
  subscribe(listener: (state: RunState) => void): () => void {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  start(input: unknown): boolean {
    if (this.disposed || active(this.state.status)) return false;
    const parsed = browserScenarioSchema.safeParse(input);
    if (!parsed.success) {
      this.update({ ...idle(), status: 'error', error: { code: 'validation_error', message: 'Invalid simulation configuration or browser safety limits.' } });
      return false;
    }
    if (this.sequence >= Number.MAX_SAFE_INTEGER) {
      this.update({ ...idle(), status: 'error', error: { code: 'run_id_exhausted', message: 'Cannot start another run.' } });
      return false;
    }
    const runId = ++this.sequence;
    this.state = { ...idle(), status: 'starting', runId, config: parsed.data };
    try {
      const transport = this.createTransport({ message: (data) => this.receive(runId, data), failure: () => this.fail(runId, 'worker_error', 'Simulation worker failed.') });
      if (this.disposed || this.state.runId !== runId || !active(this.state.status)) {
        transport.terminate();
        return false;
      }
      this.transport = transport;
      this.timer = this.timers.schedule(() => this.fail(runId, 'execution_timeout', 'Simulation worker timed out; no final result is available.'), 30_000);
      transport.post({ protocolVersion: PROTOCOL_VERSION, runId, type: 'start', config: parsed.data, engineVersion: ENGINE_VERSION });
    } catch {
      this.fail(runId, 'worker_error', 'Simulation worker could not be started.');
      return false;
    }
    if (this.state.runId === runId && active(this.state.status)) this.notify();
    return this.state.runId === runId && this.state.status !== 'error';
  }

  cancel(): void {
    const { runId, status } = this.state;
    if (this.disposed || runId === null || (status !== 'starting' && status !== 'running') || this.transport === null) return;
    this.clearTimer();
    this.update({ ...this.state, status: 'cancelling' });
    if (this.disposed || this.state.runId !== runId || this.state.status !== 'cancelling' || this.transport === null) return;
    this.timer = this.timers.schedule(() => this.fail(runId, 'cancel_timeout', 'Cancellation timed out; no final result is available.'), 2_000);
    try {
      this.transport.post({ protocolVersion: PROTOCOL_VERSION, runId, type: 'cancel' });
    } catch {
      this.fail(runId, 'worker_error', 'Cancellation could not be sent; no final result is available.');
    }
  }

  reset(): void {
    if (this.disposed) return;
    this.state = idle();
    this.cleanup();
    this.notify();
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cleanup();
    this.state = idle();
    this.listeners.clear();
  }

  private receive(runId: number, input: unknown): void {
    if (this.disposed || this.state.runId !== runId || !active(this.state.status)) return;
    const identity = runIdSchema.safeParse(input);
    if (identity.success && identity.data.runId !== runId) return;
    const parsed = responseSchema.safeParse(input);
    if (!parsed.success) { this.fail(runId, 'protocol_error', 'Simulation worker sent an invalid response.'); return; }
    const message = parsed.data;
    if (message.type === 'error') {
      const safeMessage = message.code === 'validation_error' ? 'Invalid simulation configuration.'
        : message.code === 'protocol_error' ? 'Invalid worker request.' : 'Simulation execution failed.';
      this.fail(runId, message.code, safeMessage);
      return;
    }
    if (message.type === 'started') {
      if (this.state.status === 'starting') this.update({ ...this.state, status: 'running' });
      return;
    }
    if (this.state.status === 'starting') { this.fail(runId, 'protocol_error', 'Simulation worker did not acknowledge the run.'); return; }
    const config = this.state.config;
    if (config === null) { this.fail(runId, 'protocol_error', 'Simulation configuration is unavailable.'); return; }
    if (message.type === 'progress') {
      if (message.processedEvents > config.limits.maxProcessedEvents || message.nowMs > config.arrival.horizonMs + config.limits.maxDrainMs) {
        this.fail(runId, 'protocol_error', 'Simulation worker sent invalid progress.');
      } else if (message.processedEvents > this.state.processedEvents && message.nowMs >= this.state.nowMs) {
        this.update({ ...this.state, processedEvents: message.processedEvents, nowMs: message.nowMs });
      }
      return;
    }
    const result = message.result;
    if (JSON.stringify(result.config) !== JSON.stringify(config) || result.processedEvents < this.state.processedEvents || result.stopTimeMs < this.state.nowMs) {
      this.fail(runId, 'protocol_error', 'Simulation worker returned an inconsistent result.');
      return;
    }
    this.state = { ...this.state, status: result.status, result, processedEvents: result.processedEvents, nowMs: result.stopTimeMs };
    this.cleanup();
    this.notify();
  }

  private fail(runId: number, code: string, message: string): void {
    if (this.disposed || this.state.runId !== runId || !active(this.state.status)) return;
    this.state = { ...this.state, status: 'error', error: { code, message } };
    this.cleanup();
    this.notify();
  }
  private clearTimer(): void { if (this.timer !== null) this.timers.cancel(this.timer); this.timer = null; }
  private cleanup(): void {
    this.clearTimer();
    const transport = this.transport;
    this.transport = null;
    if (transport !== null) transport.terminate();
  }
  private update(state: RunState): void { this.state = state; this.notify(); }
  private notify(): void { for (const listener of this.listeners) listener(this.state); }
}

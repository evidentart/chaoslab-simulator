import { ENGINE_VERSION } from '../../domain/config.js';
import { PROTOCOL_VERSION, requestSchema, runIdSchema, type WorkerResponse } from '../../application/worker-protocol.js';
import { SimulationEngine } from '../../simulation/engine.js';

export interface WorkerScheduler {
  schedule(callback: () => void, delayMs: number): number;
  cancel(handle: number): void;
  now(): number;
}

/** One instance handles at most one run. All scheduled callbacks execute between messages. */
export class WorkerRuntime {
  private engine: SimulationEngine | null = null;
  private runId: number | null = null;
  private task: number | null = null;
  private terminal = false;
  private processedEvents = 0;
  private lastProgressAt = 0;

  constructor(private readonly scheduler: WorkerScheduler, private readonly send: (message: WorkerResponse) => void) {}

  receive(input: unknown): void {
    if (this.terminal) return;
    const identity = runIdSchema.safeParse(input);
    if (!identity.success) throw new Error('Invalid worker message envelope');
    if (this.runId !== null && identity.data.runId !== this.runId) return;
    const parsed = requestSchema.safeParse(input);
    if (!parsed.success) {
      this.runId ??= identity.data.runId;
      const candidate = identity.data;
      const code = candidate.type === 'start' && candidate.protocolVersion === PROTOCOL_VERSION && candidate.engineVersion === ENGINE_VERSION
        ? 'validation_error' : 'protocol_error';
      this.fail(code);
      return;
    }
    const request = parsed.data;
    if (request.type === 'cancel') {
      if (this.engine === null || this.runId !== request.runId) return;
      try {
        this.engine.cancel();
        this.finish();
      } catch {
        if (this.terminal) throw new Error('Worker response delivery failed');
        this.fail('execution_error');
      }
      return;
    }
    if (this.runId !== null) { this.fail('protocol_error'); return; }
    this.runId = request.runId;
    try {
      this.engine = new SimulationEngine(request.config, { diagnosticLimit: 0 });
      this.lastProgressAt = this.scheduler.now();
      this.send({ protocolVersion: PROTOCOL_VERSION, runId: request.runId, type: 'started' });
      this.task = this.scheduler.schedule(() => this.tick(), 0);
    } catch {
      if (this.terminal) throw new Error('Worker response delivery failed');
      this.fail('execution_error');
    }
  }

  dispose(): void {
    this.terminal = true;
    if (this.task !== null) this.scheduler.cancel(this.task);
    this.task = null;
    this.engine = null;
  }

  private tick(): void {
    this.task = null;
    if (this.terminal || this.engine === null || this.runId === null) return;
    try {
      const step = this.engine.step(256);
      this.processedEvents += step.processed;
      if (step.done) { this.finish(); return; }
      const now = this.scheduler.now();
      if (now - this.lastProgressAt >= 100) {
        this.send({ protocolVersion: PROTOCOL_VERSION, runId: this.runId, type: 'progress', processedEvents: this.processedEvents, nowMs: this.engine.nowMs });
        this.lastProgressAt = now;
      }
      this.task = this.scheduler.schedule(() => this.tick(), 0);
    } catch {
      if (this.terminal) throw new Error('Worker response delivery failed');
      this.fail('execution_error');
    }
  }

  private finish(): void {
    if (this.terminal || this.engine === null || this.runId === null) return;
    const message: WorkerResponse = { protocolVersion: PROTOCOL_VERSION, runId: this.runId, type: 'finished', result: this.engine.result() };
    this.dispose();
    this.send(message);
  }

  private fail(code: 'validation_error' | 'protocol_error' | 'execution_error'): void {
    if (this.terminal || this.runId === null) return;
    const message: WorkerResponse = {
      protocolVersion: PROTOCOL_VERSION, runId: this.runId, type: 'error', code,
      message: code === 'validation_error' ? 'Invalid simulation configuration.' : code === 'protocol_error' ? 'Invalid worker request.' : 'Simulation execution failed.',
    };
    this.dispose();
    this.send(message);
  }
}

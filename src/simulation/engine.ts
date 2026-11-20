import { ENGINE_VERSION, parseScenario, type ScenarioConfig } from '../domain/config.js';
import type { Event, EventDraft, RequestRecord, RequestState, RunResult, RunStatus, ServiceId, StopReason, TerminalReason, TransitionRecord } from '../domain/types.js';
import { EventScheduler } from './scheduler.js';
import { NumericAccumulator, ServiceState } from './service.js';
import { SamplingLimitError } from './prng.js';
import { createRandomStreams, quantizedExponentialGap } from './sampling.js';
import { TrafficAccumulator } from './traffic.js';

export interface EngineOptions {
  readonly diagnosticLimit?: number;
  readonly invariantChecks?: boolean;
}

export interface StepResult {
  readonly processed: number;
  readonly lastEvent: Event | null;
  readonly done: boolean;
}

const allowed: Record<RequestState, readonly RequestState[]> = {
  created: ['queued_api', 'running_api', 'rejected'],
  queued_api: ['running_api', 'failed'],
  running_api: ['queued_db', 'running_db', 'rejected', 'failed'],
  queued_db: ['running_db', 'failed'],
  running_db: ['completed', 'failed'],
  completed: [],
  rejected: [],
  failed: [],
};

export class SimulationEngine {
  private readonly config: ScenarioConfig;
  private readonly scheduler: EventScheduler;
  private readonly api: ServiceState;
  private readonly database: ServiceState;
  private readonly random: ReturnType<typeof createRandomStreams>;
  private readonly live = new Map<string, RequestRecord>();
  private readonly latency = new NumericAccumulator();
  private readonly traffic = new TrafficAccumulator();
  private readonly transitions: TransitionRecord[] = [];
  private readonly diagnosticLimit: number;
  private readonly invariantChecks: boolean;
  private nextRequestId = 1;
  private offered = 0;
  private completed = 0;
  private rejected = 0;
  private failed = 0;
  private completedWithinWindow = 0;
  private peakLiveRequests = 0;
  private haltReason: StopReason | null = null;
  private finalResult: RunResult | null = null;

  constructor(input: unknown, options: EngineOptions = {}) {
    this.config = parseScenario(input);
    const limit = options.diagnosticLimit ?? 0;
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > 200) throw new RangeError('diagnosticLimit must be between 0 and 200');
    this.diagnosticLimit = limit;
    this.invariantChecks = options.invariantChecks ?? false;
    this.scheduler = new EventScheduler(this.config.limits);
    this.random = createRandomStreams(this.config.seed);
    const T = this.config.arrival.horizonMs;
    const outages = this.config.modelVersion === 3 ? this.config.outages : { api: null, database: null };
    this.api = new ServiceState('api', this.config.api.capacity, this.config.api.queueCapacity, T, outages.api !== null);
    this.database = new ServiceState('database', this.config.database.capacity, this.config.database.queueCapacity, T, outages.database !== null);
    const boundaries: Extract<EventDraft, { kind: 'service_failure' | 'service_recovery' }>[] = [];
    for (const serviceId of ['api', 'database'] as const) {
      const outage = outages[serviceId];
      if (outage !== null) boundaries.push(
        { kind: 'service_failure', serviceId, atMs: outage.failureAtMs },
        { kind: 'service_recovery', serviceId, atMs: outage.recoveryAtMs },
      );
    }
    // Controls receive earlier sequences than all traffic and completion events.
    boundaries.sort((a, b) => a.atMs - b.atMs || (a.serviceId === b.serviceId ? 0 : a.serviceId === 'api' ? -1 : 1));
    for (const boundary of boundaries) this.schedule(boundary);
    if (T > 0 && this.haltReason === null) {
      const initialAt = this.config.modelVersion !== 1 && this.config.arrival.kind === 'quantized_exponential'
        ? quantizedExponentialGap(this.random.arrival, this.config.arrival.ratePerSecond) - 1
        : 0;
      if (initialAt < T) this.schedule({ kind: 'request_arrival', atMs: initialAt });
    }
  }

  get done(): boolean { return this.finalResult !== null; }
  get nowMs(): number { return this.scheduler.nowMs; }

  private schedule(draft: EventDraft): void {
    if (this.haltReason !== null) return;
    this.haltReason = this.scheduler.schedule(draft);
  }

  private record(request: RequestRecord, from: RequestState | null, to: RequestState, atMs: number, reason: TerminalReason | null = null): void {
    if (this.transitions.length < this.diagnosticLimit) {
      this.transitions.push({ requestId: request.id, from, to, atMs, reason });
    }
  }

  private transition(request: RequestRecord, next: RequestState, atMs: number, reason: TerminalReason | null = null): void {
    const previous = request.state;
    if (!allowed[previous].includes(next)) throw new Error(`Illegal request transition ${previous} -> ${next}`);
    if (atMs < request.createdAtMs) throw new Error('Request transition before creation');
    request.state = next;
    this.record(request, previous, next, atMs, reason);
  }

  private terminal(request: RequestRecord, state: 'completed' | 'rejected' | 'failed', reason: TerminalReason, atMs: number): void {
    this.transition(request, state, atMs, reason);
    if (!this.live.delete(request.id)) throw new Error('Request completed twice or was lost');
    this.traffic.record(state, atMs);
    if (state === 'completed') {
      this.completed++;
      if (atMs < this.config.arrival.horizonMs) this.completedWithinWindow++;
      this.latency.add(atMs - request.createdAtMs);
    } else if (state === 'rejected') {
      this.rejected++;
    } else {
      this.failed++;
    }
  }

  private serviceDuration(serviceId: ServiceId): number {
    if (this.config.modelVersion === 1) {
      return serviceId === 'api' ? this.config.api.durationMs : this.config.database.durationMs;
    }
    const duration = serviceId === 'api' ? this.config.api.duration : this.config.database.duration;
    return duration.kind === 'fixed' ? duration.durationMs : this.random[serviceId].uniformInt(duration.minMs, duration.maxMs);
  }

  private nextArrivalGap(atMs: number): number {
    if (this.config.modelVersion === 1) return this.config.arrival.gapMs;
    const arrival = this.config.arrival;
    if (arrival.kind === 'fixed') return arrival.gapMs;
    if (arrival.kind === 'quantized_exponential') return quantizedExponentialGap(this.random.arrival, arrival.ratePerSecond);
    // A phase boundary starts its own cadence. Schedule one next arrival lazily;
    // a candidate on or beyond the boundary is replaced by that boundary once.
    for (let i = arrival.phases.length - 1; i >= 0; i--) {
      const phase = arrival.phases[i];
      if (phase && phase.startMs <= atMs) {
        const nextStart = arrival.phases[i + 1]?.startMs ?? arrival.horizonMs;
        return Math.min(phase.gapMs, nextStart - atMs);
      }
    }
    throw new Error('Missing active traffic phase');
  }

  private start(service: ServiceState, request: RequestRecord, atMs: number): void {
    this.transition(request, service.id === 'api' ? 'running_api' : 'running_db', atMs);
    if (this.haltReason !== null) return;
    let durationMs: number;
    try {
      durationMs = this.serviceDuration(service.id);
    } catch (error) {
      if (!(error instanceof SamplingLimitError)) throw error;
      this.haltReason = 'sampling_limit';
      return;
    }
    const completionAt = atMs + durationMs;
    if (!Number.isSafeInteger(completionAt)) throw new RangeError('Completion timestamp overflow');
    this.schedule({ kind: 'service_completion', atMs: completionAt, serviceId: service.id, requestId: request.id });
  }

  private admit(service: ServiceState, request: RequestRecord, atMs: number): void {
    if (service.id === 'api') request.apiAdmittedAtMs = atMs;
    else request.databaseAdmittedAtMs = atMs;
    const admission = service.admit(request, atMs);
    if (admission === 'unavailable') {
      this.terminal(request, 'rejected', service.id === 'api' ? 'api_unavailable' : 'database_unavailable', atMs);
    } else if (admission === 'rejected') {
      this.terminal(request, 'rejected', service.id === 'api' ? 'api_queue_full' : 'database_queue_full', atMs);
    } else if (admission === 'queued') {
      this.transition(request, service.id === 'api' ? 'queued_api' : 'queued_db', atMs);
    } else {
      this.start(service, request, atMs);
    }
  }

  private handleArrival(event: Extract<Event, { kind: 'request_arrival' }>): void {
    const request: RequestRecord = { id: `r${this.nextRequestId++}`, createdAtMs: event.atMs, state: 'created' };
    this.live.set(request.id, request);
    this.offered++;
    this.traffic.record('offered', event.atMs);
    this.peakLiveRequests = Math.max(this.peakLiveRequests, this.live.size);
    this.record(request, null, 'created', event.atMs);
    this.admit(this.api, request, event.atMs);
    const remainingMs = this.config.arrival.horizonMs - event.atMs;
    if (this.haltReason === null && remainingMs > 1) {
      const gapMs = this.nextArrivalGap(event.atMs);
      if (gapMs < remainingMs) this.schedule({ kind: 'request_arrival', atMs: event.atMs + gapMs });
    }
  }

  private handleCompletion(event: Extract<Event, { kind: 'service_completion' }>): void {
    const service = event.serviceId === 'api' ? this.api : this.database;
    const request = this.live.get(event.requestId);
    if (request === undefined) throw new Error('Completion references an unknown or terminal request');
    const expected = event.serviceId === 'api' ? 'running_api' : 'running_db';
    if (request.state !== expected) throw new Error('Completion references a request in the wrong state');
    const admission = service.id === 'api' ? request.apiAdmittedAtMs : request.databaseAdmittedAtMs;
    const next = service.finish(request, event.atMs, admission);
    if (next !== undefined) this.start(service, next, event.atMs);
    if (event.serviceId === 'api') this.admit(this.database, request, event.atMs);
    else this.terminal(request, 'completed', 'completed', event.atMs);
  }

  private assertInvariants(): void {
    this.api.assertBounds();
    this.database.assertBounds();
    const seen = new Set<string>();
    for (const service of [this.api, this.database]) {
      const running = service.id === 'api' ? 'running_api' : 'running_db';
      const queued = service.id === 'api' ? 'queued_api' : 'queued_db';
      for (const request of service.active.values()) {
        if (request.state !== running || seen.has(request.id) || this.live.get(request.id) !== request) throw new Error('Active request invariant violated');
        seen.add(request.id);
      }
      for (const request of service.waitingRequests()) {
        if (request.state !== queued || seen.has(request.id) || this.live.get(request.id) !== request) throw new Error('Waiting request invariant violated');
        seen.add(request.id);
      }
    }
    if (seen.size !== this.live.size || this.offered !== this.completed + this.rejected + this.failed + this.live.size) {
      throw new Error('Request conservation invariant violated');
    }
    if (this.scheduler.processedCount > this.scheduler.scheduledCount) throw new Error('Event accounting invariant violated');
  }

  private finish(status: RunStatus, reason: StopReason | null, stopTimeMs: number): void {
    this.assertInvariants();
    if (status === 'complete' && this.live.size !== 0) throw new Error('Complete run has unfinished requests');
    const T = this.config.arrival.horizonMs;
    const observedUntilMs = status === 'complete' ? T : Math.min(stopTimeMs, T);
    const fullWindow = observedUntilMs >= T;
    this.finalResult = {
      engineVersion: ENGINE_VERSION,
      config: this.config,
      status,
      stopReason: reason,
      stopTimeMs,
      observedUntilMs,
      processedEvents: this.scheduler.processedCount,
      scheduledEvents: this.scheduler.scheduledCount,
      peakPendingEvents: this.scheduler.peakPendingCount,
      peakLiveRequests: this.peakLiveRequests,
      offered: this.offered,
      completed: this.completed,
      rejected: this.rejected,
      failed: this.failed,
      failureFraction: this.offered === 0 ? null : this.failed / this.offered,
      unfinished: this.live.size,
      completedWithinWindow: this.completedWithinWindow,
      completionFraction: this.offered === 0 ? null : this.completed / this.offered,
      rejectionFraction: this.offered === 0 ? null : this.rejected / this.offered,
      windowThroughputPerSecond: fullWindow && T > 0 ? this.completedWithinWindow / (T / 1000) : null,
      latencyMs: this.latency.snapshot(),
      api: this.api.result(fullWindow),
      database: this.database.result(fullWindow),
      diagnosticTransitions: [...this.transitions],
      traffic: this.traffic.snapshot(status === 'complete'
        ? Math.max(T, this.offered === 0 ? 0 : this.scheduler.nowMs + 1)
        : stopTimeMs + 1),
    };
  }

  private finishIfTerminal(): boolean {
    if (this.finalResult !== null) return true;
    if (this.haltReason !== null) {
      this.finish('truncated', this.haltReason, this.scheduler.nowMs);
      return true;
    }
    const next = this.scheduler.peek();
    if (next === undefined) {
      if (this.live.size !== 0) throw new Error('Event heap emptied with live requests');
      this.finish('complete', null, this.scheduler.nowMs);
      return true;
    }
    const cutoff = this.config.arrival.horizonMs + this.config.limits.maxDrainMs;
    if (next.atMs > cutoff) {
      this.finish('truncated', 'drain_limit', cutoff);
      return true;
    }
    if (this.scheduler.processedCount >= this.config.limits.maxProcessedEvents) {
      this.finish('truncated', 'max_processed_events', this.scheduler.nowMs);
      return true;
    }
    if (next.kind === 'request_arrival' && this.offered >= this.config.limits.maxRequests) {
      this.finish('truncated', 'max_requests', this.scheduler.nowMs);
      return true;
    }
    return false;
  }

  step(maxEvents = 1): StepResult {
    if (!Number.isSafeInteger(maxEvents) || maxEvents < 1) throw new RangeError('maxEvents must be a positive safe integer');
    let processed = 0;
    let lastEvent: Event | null = null;
    while (processed < maxEvents && this.finalResult === null) {
      if (this.finishIfTerminal()) break;
      const event = this.scheduler.pop();
      if (event === undefined) throw new Error('Scheduler lost pending event');
      switch (event.kind) {
        case 'request_arrival': this.handleArrival(event); break;
        case 'service_completion': this.handleCompletion(event); break;
        case 'service_failure': {
          const service = event.serviceId === 'api' ? this.api : this.database;
          const removed = this.scheduler.cancelServiceCompletions(service.id);
          if (removed !== service.activeCount) throw new Error('Failed service completion ownership mismatch');
          for (const request of service.fail(event.atMs)) {
            this.terminal(request, 'failed', service.id === 'api' ? 'api_service_failure' : 'database_service_failure', event.atMs);
          }
          break;
        }
        case 'service_recovery':
          (event.serviceId === 'api' ? this.api : this.database).recover(event.atMs);
          break;
        default: {
          const unexpected: never = event;
          throw new Error(`Unsupported event: ${unexpected}`);
        }
      }
      if (this.invariantChecks) this.assertInvariants();
      processed++;
      lastEvent = event;
      this.finishIfTerminal();
    }
    return { processed, lastEvent, done: this.finalResult !== null };
  }

  cancel(): void {
    if (this.finalResult === null && !this.finishIfTerminal()) this.finish('cancelled', 'cancelled', this.scheduler.nowMs);
  }

  result(): RunResult {
    if (this.finalResult === null) throw new Error('Run has not ended');
    return this.finalResult;
  }

  runToEnd(batchSize = 1_024, shouldCancel?: () => boolean): RunResult {
    while (!this.done) {
      if (shouldCancel?.()) this.cancel();
      else this.step(batchSize);
    }
    return this.result();
  }
}

export function runScenario(input: unknown, options: EngineOptions = {}): RunResult {
  return new SimulationEngine(input, options).runToEnd();
}

import type { RequestRecord, ServiceId, ServiceResult } from '../domain/types.js';

class FifoQueue<T> {
  private values: (T | undefined)[] = [];
  private head = 0;
  get length(): number { return this.values.length - this.head; }
  *items(): Iterable<T> {
    for (let i = this.head; i < this.values.length; i++) {
      const value = this.values[i];
      if (value === undefined) throw new Error('FIFO invariant violated');
      yield value;
    }
  }
  push(value: T): void { this.values.push(value); }
  shift(): T | undefined {
    if (this.length === 0) return undefined;
    const value = this.values[this.head];
    this.values[this.head++] = undefined;
    if (value === undefined) throw new Error('FIFO invariant violated');
    if (this.head >= 64 && this.head * 2 >= this.values.length) {
      this.values = this.values.slice(this.head);
      this.head = 0;
    }
    return value;
  }
}

export class NumericAccumulator {
  private countValue = 0;
  private sumValue = 0;
  private minValue: number | null = null;
  private maxValue: number | null = null;

  add(value: number): void {
    if (!Number.isSafeInteger(value) || value < 0 || !Number.isSafeInteger(this.sumValue + value)) {
      throw new RangeError('Metric value overflow or negative value');
    }
    this.countValue++;
    this.sumValue += value;
    this.minValue = this.minValue === null ? value : Math.min(this.minValue, value);
    this.maxValue = this.maxValue === null ? value : Math.max(this.maxValue, value);
  }

  snapshot() {
    return {
      count: this.countValue,
      sum: this.sumValue,
      min: this.minValue,
      max: this.maxValue,
      mean: this.countValue === 0 ? null : this.sumValue / this.countValue,
    };
  }
}

export type Admission = 'started' | 'queued' | 'rejected' | 'unavailable';

export class ServiceState {
  readonly active = new Map<string, RequestRecord>();
  private readonly waiting = new FifoQueue<RequestRecord>();
  private readonly waits = new NumericAccumulator();
  private lastIntegratedMs = 0;
  private busySlotMs = 0;
  private queueLengthMs = 0;
  private acceptedCount = 0;
  private rejectedCount = 0;
  private peakActiveCount = 0;
  private peakWaitingCount = 0;
  private down = false;
  private failedAtMs: number | null = null;
  private recoveredAtMs: number | null = null;
  private downtimeMs = 0;
  private failedActiveCount = 0;
  private failedQueuedCount = 0;
  private rejectedUnavailableCount = 0;

  constructor(
    readonly id: ServiceId,
    readonly capacity: number,
    readonly queueCapacity: number,
    private readonly horizonMs: number,
    private readonly outageConfigured = false,
  ) {}

  get waitingCount(): number { return this.waiting.length; }
  get activeCount(): number { return this.active.size; }
  *waitingRequests(): Iterable<RequestRecord> { yield* this.waiting.items(); }

  private integrate(atMs: number): void {
    const until = Math.min(atMs, this.horizonMs);
    const elapsed = until - this.lastIntegratedMs;
    if (elapsed < 0) throw new Error('Service metrics moved backward');
    this.busySlotMs += this.activeCount * elapsed;
    this.queueLengthMs += this.waitingCount * elapsed;
    if (this.down) this.downtimeMs += elapsed;
    if (!Number.isSafeInteger(this.busySlotMs) || !Number.isSafeInteger(this.queueLengthMs)) {
      throw new RangeError('Resource metric overflow');
    }
    this.lastIntegratedMs = until;
  }

  admit(request: RequestRecord, atMs: number): Admission {
    this.integrate(atMs);
    if (this.down) {
      this.rejectedCount++;
      this.rejectedUnavailableCount++;
      return 'unavailable';
    }
    if (this.activeCount < this.capacity) {
      this.active.set(request.id, request);
      this.acceptedCount++;
      this.waits.add(0);
      this.peakActiveCount = Math.max(this.peakActiveCount, this.activeCount);
      return 'started';
    }
    if (this.waitingCount < this.queueCapacity) {
      this.waiting.push(request);
      this.acceptedCount++;
      this.peakWaitingCount = Math.max(this.peakWaitingCount, this.waitingCount);
      return 'queued';
    }
    this.rejectedCount++;
    return 'rejected';
  }

  fail(atMs: number): readonly RequestRecord[] {
    if (!this.outageConfigured || this.failedAtMs !== null || this.down) throw new Error('Invalid service failure');
    this.integrate(atMs);
    this.failedAtMs = atMs;
    this.down = true;
    // Map insertion order is service-start order; waiting work follows FIFO order.
    const lost = [...this.active.values(), ...this.waiting.items()];
    this.failedActiveCount += this.activeCount;
    this.failedQueuedCount += this.waitingCount;
    this.active.clear();
    while (this.waiting.length > 0) this.waiting.shift();
    return lost;
  }

  recover(atMs: number): void {
    if (!this.down || this.failedAtMs === null || atMs <= this.failedAtMs) throw new Error('Invalid service recovery');
    this.integrate(atMs);
    this.recoveredAtMs = atMs;
    this.down = false;
  }

  finish(request: RequestRecord, atMs: number, admittedAtMs: number | undefined): RequestRecord | undefined {
    if (this.active.get(request.id) !== request) throw new Error('Completion does not own a service slot');
    if (admittedAtMs === undefined || admittedAtMs > atMs) throw new Error('Running request lacks valid admission time');
    this.integrate(atMs);
    this.active.delete(request.id);
    const next = this.waiting.shift();
    if (next !== undefined) {
      const admission = this.id === 'api' ? next.apiAdmittedAtMs : next.databaseAdmittedAtMs;
      if (admission === undefined || admission > atMs) throw new Error('Queued request lacks valid admission time');
      this.active.set(next.id, next);
      this.waits.add(atMs - admission);
    }
    return next;
  }

  result(fullWindow: boolean): ServiceResult {
    if (fullWindow) this.integrate(this.horizonMs);
    const T = this.horizonMs;
    return {
      accepted: this.acceptedCount,
      rejected: this.rejectedCount,
      failedActive: this.failedActiveCount,
      failedQueued: this.failedQueuedCount,
      rejectedUnavailable: this.rejectedUnavailableCount,
      outage: this.outageConfigured ? {
        failedAtMs: this.failedAtMs,
        recoveredAtMs: this.recoveredAtMs,
        windowDowntimeMs: fullWindow ? this.downtimeMs : null,
      } : null,
      waitMs: this.waits.snapshot(),
      busySlotMs: fullWindow ? this.busySlotMs : null,
      queueLengthMs: fullWindow ? this.queueLengthMs : null,
      utilization: fullWindow && T > 0 ? this.busySlotMs / (this.capacity * T) : null,
      meanQueueLength: fullWindow && T > 0 ? this.queueLengthMs / T : null,
      peakActive: this.peakActiveCount,
      peakWaiting: this.peakWaitingCount,
    };
  }

  assertBounds(): void {
    if (this.down && (this.activeCount !== 0 || this.waitingCount !== 0)) throw new Error('Unavailable service owns work');
    if (this.activeCount < 0 || this.activeCount > this.capacity || this.waitingCount < 0 || this.waitingCount > this.queueCapacity) {
      throw new Error(`${this.id} capacity or queue invariant violated`);
    }
  }
}

import type { Event, EventDraft, ServiceId, StopReason } from '../domain/types.js';
import { MinHeap } from './heap.js';

export interface SchedulerLimits {
  readonly maxScheduledEvents: number;
  readonly maxPendingEvents: number;
}

export class EventScheduler {
  private readonly heap = new MinHeap<Event>((a, b) => a.atMs - b.atMs || a.sequence - b.sequence);
  private nextSequence = 1;
  private clockMs = 0;
  private processed = 0;
  private peakPending = 0;

  constructor(private readonly limits: SchedulerLimits) {}

  get nowMs(): number { return this.clockMs; }
  get pendingCount(): number { return this.heap.size; }
  get processedCount(): number { return this.processed; }
  get scheduledCount(): number { return this.nextSequence - 1; }
  get peakPendingCount(): number { return this.peakPending; }
  peek(): Event | undefined { return this.heap.peek(); }

  schedule(draft: EventDraft): StopReason | null {
    if (!Number.isSafeInteger(draft.atMs) || draft.atMs < this.clockMs) {
      throw new RangeError('Event time must be a safe integer at or after the logical clock');
    }
    if (this.scheduledCount >= this.limits.maxScheduledEvents) return 'max_scheduled_events';
    if (this.pendingCount >= this.limits.maxPendingEvents) return 'max_pending_events';
    const sequence = this.nextSequence++;
    const base = { eventId: `e${sequence}`, sequence, atMs: draft.atMs };
    const event: Event = { ...draft, ...base };
    this.heap.push(event);
    this.peakPending = Math.max(this.peakPending, this.pendingCount);
    return null;
  }

  cancelServiceCompletions(serviceId: ServiceId): number {
    return this.heap.removeWhere((event) => event.kind === 'service_completion' && event.serviceId === serviceId);
  }

  pop(): Event | undefined {
    const event = this.heap.pop();
    if (event === undefined) return undefined;
    if (event.atMs < this.clockMs) throw new Error('Logical clock moved backward');
    this.clockMs = event.atMs;
    this.processed++;
    return event;
  }
}

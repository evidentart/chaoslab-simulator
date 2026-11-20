import type { ScenarioConfig } from './config.js';

export type ServiceId = 'api' | 'database';
export type RequestState = 'created' | 'queued_api' | 'running_api' | 'queued_db' | 'running_db' | 'completed' | 'rejected' | 'failed';
export type TerminalReason = 'completed' | 'api_queue_full' | 'database_queue_full' | 'api_unavailable' | 'database_unavailable' | 'api_service_failure' | 'database_service_failure';

export interface RequestRecord {
  readonly id: string;
  readonly createdAtMs: number;
  state: RequestState;
  apiAdmittedAtMs?: number;
  databaseAdmittedAtMs?: number;
}

interface EventBase {
  readonly eventId: string;
  readonly atMs: number;
  readonly sequence: number;
}
export type Event =
  | (EventBase & { readonly kind: 'request_arrival' })
  | (EventBase & { readonly kind: 'service_completion'; readonly serviceId: ServiceId; readonly requestId: string })
  | (EventBase & { readonly kind: 'service_failure' | 'service_recovery'; readonly serviceId: ServiceId });
export type EventDraft =
  | { readonly kind: 'request_arrival'; readonly atMs: number }
  | { readonly kind: 'service_completion'; readonly atMs: number; readonly serviceId: ServiceId; readonly requestId: string }
  | { readonly kind: 'service_failure' | 'service_recovery'; readonly atMs: number; readonly serviceId: ServiceId };

export type StopReason = 'cancelled' | 'drain_limit' | 'max_processed_events' | 'max_scheduled_events' | 'max_pending_events' | 'max_requests' | 'sampling_limit';
export type RunStatus = 'complete' | 'truncated' | 'cancelled';

export interface NumericSummary {
  readonly count: number;
  readonly sum: number;
  readonly min: number | null;
  readonly max: number | null;
  readonly mean: number | null;
}

export interface ServiceResult {
  readonly accepted: number;
  readonly rejected: number;
  readonly failedActive: number;
  readonly failedQueued: number;
  readonly rejectedUnavailable: number;
  readonly outage: {
    readonly failedAtMs: number | null;
    readonly recoveredAtMs: number | null;
    readonly windowDowntimeMs: number | null;
  } | null;
  readonly waitMs: NumericSummary;
  readonly busySlotMs: number | null;
  readonly queueLengthMs: number | null;
  readonly utilization: number | null;
  readonly meanQueueLength: number | null;
  readonly peakActive: number;
  readonly peakWaiting: number;
}

export interface TransitionRecord {
  readonly requestId: string;
  readonly atMs: number;
  readonly from: RequestState | null;
  readonly to: RequestState;
  readonly reason: TerminalReason | null;
}

export const MAX_TRAFFIC_BUCKETS = 128;

export interface TrafficBucket {
  readonly startMs: number;
  readonly endMs: number;
  readonly offered: number;
  readonly completed: number;
  readonly rejected: number;
  readonly failed: number;
}

export interface TrafficTimeline {
  readonly bucketWidthMs: number;
  readonly endMs: number;
  readonly buckets: readonly TrafficBucket[];
}

export interface RunResult {
  readonly engineVersion: string;
  readonly config: ScenarioConfig;
  readonly status: RunStatus;
  readonly stopReason: StopReason | null;
  readonly stopTimeMs: number;
  readonly observedUntilMs: number;
  readonly processedEvents: number;
  readonly scheduledEvents: number;
  readonly peakPendingEvents: number;
  readonly peakLiveRequests: number;
  readonly offered: number;
  readonly completed: number;
  readonly rejected: number;
  readonly unfinished: number;
  readonly completedWithinWindow: number;
  readonly completionFraction: number | null;
  readonly rejectionFraction: number | null;
  readonly failed: number;
  readonly failureFraction: number | null;
  readonly windowThroughputPerSecond: number | null;
  readonly latencyMs: NumericSummary;
  readonly api: ServiceResult;
  readonly database: ServiceResult;
  readonly diagnosticTransitions: readonly TransitionRecord[];
  readonly traffic: TrafficTimeline;
}

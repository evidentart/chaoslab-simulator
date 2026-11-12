import type { NumericSummary, RunResult, ServiceResult, StopReason } from '../../domain/types.js';

const reasonLabels: Record<StopReason, string> = {
  cancelled: 'Cancelled by visitor', drain_limit: 'Drain time limit reached', max_processed_events: 'Processed event limit reached',
  max_scheduled_events: 'Scheduled event limit reached', max_pending_events: 'Pending event limit reached',
  max_requests: 'Request limit reached', sampling_limit: 'Sampling attempt limit reached',
};
const format = (value: number | null): string => value === null ? 'Not available' : new Intl.NumberFormat('en-US', { maximumSignificantDigits: 10 }).format(value);
const percent = (value: number | null): string => value === null ? 'Not available' : `${format(value * 100)}%`;
const milliseconds = (value: number | null): string => value === null ? 'Not available' : `${format(value)} ms`;

function Summary({ label, summary }: { label: string; summary: NumericSummary }) {
  return <div className="summary-line"><strong>{label}</strong><span>Count {format(summary.count)} · Mean {milliseconds(summary.mean)} · Min {milliseconds(summary.min)} · Max {milliseconds(summary.max)}</span></div>;
}

function ServiceMetrics({ label, service }: { label: string; service: ServiceResult }) {
  return <section className="result-service" aria-label={`${label} results`}>
    <h4>{label}</h4>
    <dl className="result-list">
      <div><dt>Accepted / rejected at stage</dt><dd>{format(service.accepted)} / {format(service.rejected)}</dd></div>
      <div><dt>Window utilization</dt><dd>{percent(service.utilization)}</dd></div>
      <div><dt>Window mean queue length</dt><dd>{format(service.meanQueueLength)}</dd></div>
      <div><dt>Peak active / waiting</dt><dd>{format(service.peakActive)} / {format(service.peakWaiting)}</dd></div>
    </dl>
    <Summary label="Queue wait for requests that started" summary={service.waitMs} />
  </section>;
}

export function SimulationResults({ result }: { result: RunResult }) {
  const { config } = result;
  const describeDuration = (duration: { kind: 'fixed'; durationMs: number } | { kind: 'discrete_uniform'; minMs: number; maxMs: number }) =>
    duration.kind === 'fixed' ? `fixed ${format(duration.durationMs)} ms` : `uniform ${format(duration.minMs)}–${format(duration.maxMs)} ms`;
  const describeService = (service: typeof config.api) => `capacity ${format(service.capacity)}, queue ${format(service.queueCapacity)}, ${'durationMs' in service ? `fixed ${format(service.durationMs)} ms` : describeDuration(service.duration)}`;
  const traffic = 'gapMs' in config.arrival
    ? `Fixed gap ${format(config.arrival.gapMs)} ms`
    : `Quantized-exponential, ${format(config.arrival.ratePerSecond)} requests/s`;
  return <section className="runner-results" aria-labelledby="results-title">
    <div className="result-heading"><div><p className="section-label">SIMULATED RESULTS</p><h3 id="results-title">Run {result.status === 'complete' ? 'completed' : result.status}</h3></div><span className="tag">{result.engineVersion} / MODEL {config.modelVersion}</span></div>
    {result.status !== 'complete' && <p className="partial-notice">This is a partial run. Unfinished requests are included in accounting; window metrics may be unavailable. Do not interpret it as a completed estimate.</p>}
    <p className="result-caption">Seed {format(config.seed)} · Stop: {result.stopReason === null ? 'Naturally complete' : reasonLabels[result.stopReason]} · Logical stop {format(result.stopTimeMs)} ms</p>
    <p className="result-caption">Arrival window [0, {format(config.arrival.horizonMs)}) ms; observed through {format(result.observedUntilMs)} ms. Completion and latency totals include drain after the arrival window.</p>
    <dl className="result-cards">
      <div><dt>Offered</dt><dd>{format(result.offered)}</dd></div><div><dt>Completed</dt><dd>{format(result.completed)}</dd></div>
      <div><dt>Rejected</dt><dd>{format(result.rejected)}</dd></div><div><dt>Unfinished</dt><dd>{format(result.unfinished)}</dd></div>
    </dl>
    <p className="accounting">Offered = completed + rejected + unfinished: {format(result.offered)} = {format(result.completed)} + {format(result.rejected)} + {format(result.unfinished)}</p>
    <dl className="result-list">
      <div><dt>Completed / offered</dt><dd>{percent(result.completionFraction)}</dd></div>
      <div><dt>Rejected / offered</dt><dd>{percent(result.rejectionFraction)}</dd></div>
      <div><dt>Window throughput</dt><dd>{result.windowThroughputPerSecond === null ? 'Not available' : `${format(result.windowThroughputPerSecond)} requests/s`}</dd></div>
      <div><dt>Completed inside arrival window</dt><dd>{format(result.completedWithinWindow)}</dd></div>
      <div><dt>Processed / scheduled events</dt><dd>{format(result.processedEvents)} / {format(result.scheduledEvents)}</dd></div>
      <div><dt>Peak pending events / live requests</dt><dd>{format(result.peakPendingEvents)} / {format(result.peakLiveRequests)}</dd></div>
    </dl>
    <Summary label="End-to-end latency, completed requests only" summary={result.latencyMs} />
    <p className="metric-note">Window throughput counts completions in [0, horizon) divided by horizon in seconds. Utilization is busy-slot time / (capacity × horizon); queue length is time-weighted over that same window. Zero denominators or an incomplete window are shown as not available.</p>
    <div className="service-results"><ServiceMetrics label="API" service={result.api} /><ServiceMetrics label="Database" service={result.database} /></div>
    <details className="submitted-config"><summary>Submitted configuration</summary>
      <p>{traffic} · Horizon {format(config.arrival.horizonMs)} ms · Seed {format(config.seed)}</p>
      <p>API: {describeService(config.api)}<br />Database: {describeService(config.database)}</p>
      <p>Limits: {format(config.limits.maxRequests)} requests, {format(config.limits.maxProcessedEvents)} processed events, {format(config.limits.maxScheduledEvents)} scheduled events, {format(config.limits.maxPendingEvents)} pending events, {format(config.limits.maxDrainMs)} ms drain.</p>
    </details>
  </section>;
}

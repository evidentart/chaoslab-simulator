import { DashboardIcon } from '../../components/DashboardIcon.js';
import type { NumericSummary, RunResult, ServiceResult, StopReason } from '../../domain/types.js';
import { TrafficChart, type ChartView } from './TrafficChart.js';
import { ResultsDashboard } from './ResultsDashboard.js';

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
      {service.outage !== null && <>
        <div><dt>Failed active / queued</dt><dd>{format(service.failedActive)} / {format(service.failedQueued)}</dd></div>
        <div><dt>Rejected while unavailable</dt><dd>{format(service.rejectedUnavailable)}</dd></div>
        <div><dt>Window downtime</dt><dd>{milliseconds(service.outage.windowDowntimeMs)}</dd></div>
      </>}
    </dl>
    <Summary label="Queue wait for requests that started" summary={service.waitMs} />
  </section>;
}

export function SimulationResults({ result, draftChanged = false, preferredView, onViewChange }: { result: RunResult; draftChanged?: boolean; preferredView?: ChartView | null; onViewChange?: (view: ChartView) => void }) {
  const { config } = result;
  const hasOutages = result.api.outage !== null || result.database.outage !== null;
  const describeDuration = (duration: { kind: 'fixed'; durationMs: number } | { kind: 'discrete_uniform'; minMs: number; maxMs: number }) =>
    duration.kind === 'fixed' ? `fixed ${format(duration.durationMs)} ms` : `uniform ${format(duration.minMs)}–${format(duration.maxMs)} ms`;
  const describeService = (service: typeof config.api) => `capacity ${format(service.capacity)}, queue ${format(service.queueCapacity)}, ${'durationMs' in service ? `fixed ${format(service.durationMs)} ms` : describeDuration(service.duration)}`;
  const traffic = 'gapMs' in config.arrival
    ? `Fixed gap ${format(config.arrival.gapMs)} ms`
    : config.arrival.kind === 'phased'
      ? `Phased fixed traffic: ${config.arrival.phases.map((phase) => `${format(phase.startMs)} ms: ${format(phase.gapMs)} ms gap`).join('; ')}`
      : `Quantized-exponential, ${format(config.arrival.ratePerSecond)} requests/s`;
  return <section className="runner-results" data-status={result.status} aria-labelledby="results-title">
    <div className="result-heading"><div className="simulation-heading"><h1>Simulation Analytics</h1><p>Event-derived results from your browser-side simulation.</p></div><div className="result-heading-status"><h3 id="results-title">Run {result.status === 'complete' ? 'completed' : result.status}</h3><span className="result-version">{result.engineVersion} <span>/</span> MODEL {config.modelVersion}</span></div></div>
    {draftChanged && <p className="draft-notice" role="status">Previous run — configuration has changed.</p>}
    {result.status !== 'complete' && <p className="partial-notice">This is a partial run. Unfinished requests are included in accounting; window metrics may be unavailable. Do not interpret it as a completed estimate.</p>}
    <div className="result-metadata"><p className="result-caption">Seed <strong>{format(config.seed)}</strong><span aria-hidden="true"> / </span> Stop: <strong>{result.stopReason === null ? 'Naturally complete' : reasonLabels[result.stopReason]}</strong><span aria-hidden="true"> / </span> Logical stop <strong>{format(result.stopTimeMs)} ms</strong></p>
    </div>
    <div className={`results-overview${hasOutages ? ' with-failures' : ''}`} aria-label="Run summary">
      <div><DashboardIcon name="layers" /><span>Offered</span><strong>{format(result.offered)}</strong></div><div><DashboardIcon name="check" /><span>Completed</span><strong>{format(result.completed)}</strong></div><div><DashboardIcon name="cross" /><span>Rejected</span><strong>{format(result.rejected)}</strong></div><div><DashboardIcon name="clock" /><span>Mean completed latency</span><strong>{result.latencyMs.mean === null ? 'Not available' : `${new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 }).format(result.latencyMs.mean)} ms`}</strong></div>
      {result.status !== 'complete' && <div><span>Unfinished</span><strong>{format(result.unfinished)}</strong></div>}
      {hasOutages && <div><span>Failed</span><strong>{format(result.failed)}</strong></div>}
    </div>
    {hasOutages && <section className="outage-summary" aria-labelledby="outage-summary-title">
      <h4 id="outage-summary-title">Service outages</h4>
      <p>Failure loses active and queued work; admissions while down are rejected. Recovery restores empty capacity.</p>
      <ul>{(['api', 'database'] as const).map((id) => {
        const observed = result[id].outage;
        const planned = config.modelVersion === 3 ? config.outages[id] : null;
        if (observed === null || planned === null) return null;
        return <li key={id}><strong>{id === 'api' ? 'API' : 'Database'}</strong>: scheduled [{format(planned.failureAtMs)}, {format(planned.recoveryAtMs)}) ms.
          {' '}Failure {observed.failedAtMs === null ? 'not observed' : `observed at ${format(observed.failedAtMs)} ms`}; recovery {observed.recoveredAtMs === null ? 'not observed' : `observed at ${format(observed.recoveredAtMs)} ms`}.
          {' '}Lost active {format(result[id].failedActive)}, queued {format(result[id].failedQueued)}; unavailable rejections {format(result[id].rejectedUnavailable)}.
        </li>;
      })}</ul>
    </section>}
    <TrafficChart result={result} preferredView={preferredView} onViewChange={onViewChange}><ResultsDashboard result={result} /></TrafficChart>
    <p className="accounting">Offered = completed + rejected{hasOutages ? ' + failed' : ''} + unfinished: {format(result.offered)} = {format(result.completed)} + {format(result.rejected)}{hasOutages ? ` + ${format(result.failed)}` : ''} + {format(result.unfinished)}</p>
    <details className="dashboard-disclosure result-details"><summary>Detailed run metrics <span>WINDOW &amp; SERVICE STAGES</span></summary>
    <div className="details-heading"><div><p className="section-label">RUN BREAKDOWN</p><h4>Detailed metrics</h4></div><span>Arrival window &amp; service stages</span></div>
    <p className="result-caption">Arrival window [0, {format(config.arrival.horizonMs)}) ms; observed through {format(result.observedUntilMs)} ms. Completion and latency totals include drain after the arrival window.</p>
    <dl className="result-list run-metrics">
      <div><dt>Completed / offered</dt><dd>{percent(result.completionFraction)}</dd></div>
      <div><dt>Rejected / offered</dt><dd>{percent(result.rejectionFraction)}</dd></div>
      {hasOutages && <div><dt>Failed / offered</dt><dd>{percent(result.failureFraction)}</dd></div>}
      <div><dt>Window throughput</dt><dd>{result.windowThroughputPerSecond === null ? 'Not available' : `${format(result.windowThroughputPerSecond)} requests/s`}</dd></div>
      <div><dt>Completed inside arrival window</dt><dd>{format(result.completedWithinWindow)}</dd></div>
      <div><dt>Processed / scheduled events</dt><dd>{format(result.processedEvents)} / {format(result.scheduledEvents)}</dd></div>
      <div><dt>Peak pending events / live requests</dt><dd>{format(result.peakPendingEvents)} / {format(result.peakLiveRequests)}</dd></div>
    </dl>
    <Summary label="End-to-end latency, completed requests only" summary={result.latencyMs} />
    <p className="metric-note">Window throughput counts completions in [0, horizon) divided by horizon in seconds. Utilization is busy-slot time / (configured capacity × horizon), including downtime in the denominator; queue length is time-weighted over that same window. Zero denominators or an incomplete window are shown as not available. {hasOutages && 'Scheduled events include aborted completions removed on failure; their scheduling budget is not refunded.'}</p>
    <div className="service-results"><ServiceMetrics label="API" service={result.api} /><ServiceMetrics label="Database" service={result.database} /></div>
    </details>
    <details className="submitted-config"><summary>Submitted configuration</summary>
      <p>{traffic} · Horizon {format(config.arrival.horizonMs)} ms · Seed {format(config.seed)}</p>
      <p>API: {describeService(config.api)}<br />Database: {describeService(config.database)}</p>
      <p>Limits: {format(config.limits.maxRequests)} requests, {format(config.limits.maxProcessedEvents)} processed events, {format(config.limits.maxScheduledEvents)} scheduled events, {format(config.limits.maxPendingEvents)} pending events, {format(config.limits.maxDrainMs)} ms drain.</p>
    </details>
  </section>;
}

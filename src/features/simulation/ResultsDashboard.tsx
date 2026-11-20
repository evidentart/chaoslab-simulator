import { DashboardIcon } from '../../components/DashboardIcon.js';
import type { RunResult } from '../../domain/types.js';
import { useId, useState } from 'react';

const number = (value: number): string => Number.isInteger(value) ? value.toLocaleString('en-US') : new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 }).format(value);
const percent = (value: number): string => `${number(value * 100)}%`;
const colors = ['outcome-completed', 'outcome-rejected', 'outcome-unfinished'] as const;

export function Outcomes({ result }: { result: RunResult }) {
  const id = useId();
  const values = [
    { label: 'Completed', value: result.completed, style: colors[0] },
    { label: 'Rejected', value: result.rejected, style: colors[1] },
    ...(result.api.outage !== null || result.database.outage !== null ? [{ label: 'Failed', value: result.failed, style: 'outcome-failed' }] : []),
    { label: 'Unfinished', value: result.unfinished, style: colors[2] },
  ];
  const circumference = 2 * Math.PI * 42;
  let offset = 0;
  return <section className="analytics-card outcomes-card" aria-labelledby={`${id}-outcomes-heading`}>
    <div className="analytics-card-header"><div><span className="analytics-icon"><DashboardIcon name="layers" /></span><h4 id={`${id}-outcomes-heading`}>Request outcomes</h4></div><span>OFFERED COHORT</span></div>
    <div className="outcomes-body"><div className="donut-wrap">
      <svg viewBox="0 0 112 112" aria-hidden="true"><circle className="donut-track" cx="56" cy="56" r="42" />
        {result.offered > 0 && values.map((item) => {
          const length = item.value / result.offered * circumference;
          const start = offset;
          offset += length;
          return length > 0 ? <circle key={item.label} className={`donut-segment ${item.style}`} cx="56" cy="56" r="42" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-start} /> : null;
        })}
      </svg>
      <div className={`donut-total result-card offered${number(result.offered).length >= 5 ? ' donut-total-wide' : ''}`}><strong className="result-value">{number(result.offered)}</strong><span>OFFERED</span></div>
    </div>
    <ul className="outcome-list">{values.map((item) => <li key={item.label} className={`result-card ${item.label.toLowerCase()}`}><span><i className={`outcome-key ${item.style}`} aria-hidden="true" />{item.label}</span><strong className="result-value">{number(item.value)}</strong><span className="outcome-percent">{result.offered === 0 ? '—' : percent(item.value / result.offered)}</span></li>)}</ul></div>
    <p className="card-note">{result.offered === 0 ? 'No requests were offered; outcome percentages are unavailable.' : 'Counts share the offered-request denominator.'}{result.status !== 'complete' ? ' Partial run.' : ''}</p>
  </section>;
}

function MetricBar({ label, value, display, scale, color }: { label: string; value: number | null; display: string; scale: number; color: string }) {
  return <div className="metric-bar"><div className="metric-bar-label"><span>{label}</span><strong>{display}</strong></div><div className="metric-track" aria-hidden="true">{value !== null && <span className={color} style={{ width: `${Math.min(100, value / scale * 100)}%` }} />}</div></div>;
}

function SystemModel({ result }: { result: RunResult }) {
  return <section className="analytics-card system-model-card" aria-labelledby="system-model-heading">
    <div className="analytics-card-header"><div><span className="analytics-icon"><DashboardIcon name="route" /></span><h4 id="system-model-heading">System model</h4></div><span>FIXED ROUTE</span></div>
    <div className="model-flow" aria-label="Traffic to API server to Database">
      <div className="model-node"><DashboardIcon name="layers" /><strong>Traffic</strong><small>Generator</small></div><span className="model-arrow" aria-hidden="true">→</span>
      <div className="model-node"><DashboardIcon name="server" /><strong>API server</strong><small>{number(result.config.api.capacity)} {result.config.api.capacity === 1 ? 'slot' : 'slots'}</small></div><span className="model-arrow" aria-hidden="true">→</span>
      <div className="model-node"><DashboardIcon name="server" /><strong>Database</strong><small>{number(result.config.database.capacity)} {result.config.database.capacity === 1 ? 'slot' : 'slots'}</small></div>
    </div>
    <p className="card-note">Bounded FIFO queues: API {number(result.config.api.queueCapacity)} · Database {number(result.config.database.queueCapacity)}. Simulated stages; no network delay.</p>
  </section>;
}

export function ResultsDashboard({ result }: { result: RunResult }) {
  const [analysisOpen, setAnalysisOpen] = useState(result.status === 'complete');
  const { api, database, latencyMs } = result;
  const latencyScale = Math.max(latencyMs.max ?? 0, 1);
  const queues = [api, database];
  const queueScale = Math.max(api.peakWaiting, database.peakWaiting, 1);
  return <><div className="analytics-grid results-supporting">
    <SystemModel result={result} />
    <section className="analytics-card utilization-card" aria-labelledby="utilization-heading">
      <div className="analytics-card-header"><div><span className="analytics-icon"><DashboardIcon name="server" /></span><h4 id="utilization-heading">Service utilization</h4></div><span>ARRIVAL WINDOW</span></div>
      <div className="analytics-card-content"><p>Busy slot time / configured slot time</p>
        <MetricBar label="API server" value={api.utilization} display={api.utilization === null ? 'Not available' : percent(api.utilization)} scale={1} color="bar-api" />
        <MetricBar label="Database" value={database.utilization} display={database.utilization === null ? 'Not available' : percent(database.utilization)} scale={1} color="bar-database" />
        <p className="pressure-queues">Mean waiting: API {api.meanQueueLength === null ? 'Not available' : number(api.meanQueueLength)} · Database {database.meanQueueLength === null ? 'Not available' : number(database.meanQueueLength)}</p>
      </div><p className="card-note">Measured over [0, {number(result.config.arrival.horizonMs)}) ms. Unavailable for an incomplete window or zero horizon.</p>
    </section>
    <Outcomes result={result} />
    </div>
    <details className="dashboard-disclosure additional-analysis" open={analysisOpen} onToggle={(event) => setAnalysisOpen(event.currentTarget.open)}><summary>Additional analysis <span>LATENCY, QUEUES &amp; ADMISSIONS</span></summary>
    <div className="analytics-detail-grid">
    <section className="analytics-card" aria-labelledby="latency-heading">
      <div className="analytics-card-header"><div><span className="analytics-icon"><DashboardIcon name="clock" /></span><h4 id="latency-heading">Completed latency</h4></div><span>END TO END</span></div>
      <div className="analytics-card-content"><p>{number(latencyMs.count)} completed requests · {latencyMs.max === null ? 'no latency scale' : `shared scale 0–${number(latencyMs.max)} ms`}</p>
        {([['Minimum', latencyMs.min], ['Mean', latencyMs.mean], ['Maximum', latencyMs.max]] as const).map(([label, value], index) => <MetricBar key={label} label={label} value={value} display={value === null ? 'Not available' : `${number(value)} ms`} scale={latencyScale} color={['bar-min', 'bar-mean', 'bar-max'][index] ?? 'bar-mean'} />)}
      </div><p className="card-note">Summary of completed requests only; no distribution or percentiles are collected.</p>
    </section>
    <section className="analytics-card analytics-wide" aria-labelledby="queue-heading">
      <div className="analytics-card-header"><div><span className="analytics-icon"><DashboardIcon name="queue" /></span><h4 id="queue-heading">Queue depth</h4></div><span>REQUESTS WAITING</span></div>
      <div className="analytics-card-content"><p>Time-weighted mean in the arrival window · shared scale 0–{number(queueScale)} requests</p><div className="queue-grid">{queues.map((service, index) => <div key={index}><MetricBar label={index === 0 ? 'API server' : 'Database'} value={service.meanQueueLength} display={service.meanQueueLength === null ? 'Not available' : number(service.meanQueueLength)} scale={queueScale} color={index === 0 ? 'bar-api' : 'bar-database'} /><span className="queue-peak">Peak waiting: {number(service.peakWaiting)} · Queue places: {number(index === 0 ? result.config.api.queueCapacity : result.config.database.queueCapacity)}</span></div>)}</div></div>
      <p className="card-note">Mean is unavailable for an incomplete window or zero horizon. Peak is observed over the run, including drain.</p>
    </section>
    <section className="analytics-card analytics-wide" aria-labelledby="admission-heading">
      <div className="analytics-card-header"><div><span className="analytics-icon"><DashboardIcon name="route" /></span><h4 id="admission-heading">Stage admissions</h4></div><span>PER-STAGE COUNTS</span></div>
      <div className="analytics-card-content"><p>Requests accepted or rejected at each stage</p><div className="admission-grid">{queues.map((service, index) => {
        const total = service.accepted + service.rejected;
        return <div className="admission-row" key={index}><strong>{index === 0 ? 'API server' : 'Database'}</strong><span className="admission-attempts">{number(total)} attempts</span><div className="admission-bar" aria-hidden="true">{total > 0 && <><span className="bar-accepted" style={{ width: `${service.accepted / total * 100}%` }} /><span className="bar-rejected" style={{ width: `${service.rejected / total * 100}%` }} /></>}</div><span>Accepted {number(service.accepted)} · Rejected {number(service.rejected)}</span></div>;
      })}</div></div><p className="card-note">Bars show shares of each stage's admission attempts. Stage counts are not unique-request totals; accepted API requests may also reach the database.</p>
    </section>
    </div>
    </details>
  </>;
}

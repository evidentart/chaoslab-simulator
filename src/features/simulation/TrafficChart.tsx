import { useId, useState, type PointerEvent } from 'react';
import type { RunResult, TrafficBucket } from '../../domain/types.js';
import { trafficPresentation } from './trafficPresentation.js';

const series = [
  { key: 'offered', label: 'Offered', style: 'traffic-offered' },
  { key: 'completed', label: 'Completed', style: 'traffic-completed' },
  { key: 'rejected', label: 'Rejected', style: 'traffic-rejected' },
] as const;
const integer = (value: number): string => value.toLocaleString('en-US');
const interval = (bucket: TrafficBucket): string => `[${integer(bucket.startMs)}, ${integer(bucket.endMs)}) ms`;
const description = (bucket: TrafficBucket): string => `${interval(bucket)}: Offered ${integer(bucket.offered)}, Completed ${integer(bucket.completed)}, Rejected ${integer(bucket.rejected)}`;

export function TrafficChart({ result }: { result: RunResult }) {
  const id = useId();
  const [selected, setSelected] = useState(0);
  const [hovered, setHovered] = useState(false);
  const { endMs, buckets: sourceBuckets } = result.traffic;
  const { buckets, intervalWidthMs, sourceBucketsPerInterval } = trafficPresentation(result.traffic, result.offered);
  const index = Math.min(selected, Math.max(0, buckets.length - 1));
  const bucket = buckets[index];
  const peak = Math.max(1, ...buckets.flatMap((item) => series.map(({ key }) => item[key])));
  const tickStep = Math.max(1, Math.ceil(peak / 4));
  const tickCount = Math.ceil(peak / tickStep);
  const ceiling = tickStep * tickCount;
  const horizon = result.config.arrival.horizonMs;
  const bucketContext = bucket && (bucket.startMs < horizon && bucket.endMs > horizon ? 'Crosses arrival horizon' : bucket.startMs >= horizon ? 'After arrival horizon' : 'Within arrival window');
  const x = (time: number) => time / endMs * 800;
  const y = (count: number, row: number) => row * 100 + 87 - count / ceiling * 66;
  const pointerIndex = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const time = Math.max(0, Math.min(endMs - 1, (event.clientX - bounds.left) / bounds.width * endMs));
    return Math.min(buckets.length - 1, Math.floor(time / intervalWidthMs));
  };
  const selectPointer = (event: PointerEvent<SVGSVGElement>) => {
    setSelected(pointerIndex(event));
    setHovered(true);
  };

  return <>
    <section className="traffic-chart analytics-card" aria-labelledby={`${id}-heading`} aria-describedby={`${id}-description`}>
      <div className="analytics-card-header"><div><span className="analytics-icon" aria-hidden="true">⌁</span><h4 id={`${id}-heading`}>Request activity</h4></div><span className="traffic-resolution">UP TO {integer(intervalWidthMs)} MS / INTERVAL</span></div>
      <div className="traffic-card-body">
        <div className="traffic-toolbar"><p className="traffic-subtitle" id={`${id}-description`}>Exact requests per interval · shared scale 0–{integer(ceiling)}</p>{horizon > 0 && horizon < endMs && <span className="horizon-key"><span className="traffic-horizon-swatch" aria-hidden="true" /> Arrival horizon</span>}</div>
        {result.status !== 'complete' && <p className="partial-notice">Partial observations only. Pending events are not counted. The final timestamp may have unprocessed events; zeros do not establish that the remaining workload was idle.</p>}
        {bucket ? <figure className="traffic-figure">
          <div className="traffic-rows">
            <div className="traffic-row-labels">{series.map((item) => <div className={`traffic-row-label ${item.style}`} key={item.key}><span>{item.label}</span><strong>{integer(result[item.key])}</strong><small>{result[item.key] === 0 ? 'All intervals: 0' : 'total requests'}</small></div>)}</div>
            <div className="traffic-plot traffic-dots-plot">
              <svg viewBox="0 0 800 300" preserveAspectRatio="none" role="img" aria-labelledby={`${id}-title`} aria-describedby={`${id}-svg-description`} onPointerMove={selectPointer} onPointerDown={(event) => { if (event.pointerType !== 'mouse' && hovered && pointerIndex(event) === index) setHovered(false); else selectPointer(event); }} onPointerCancel={() => setHovered(false)} onPointerLeave={(event) => { if (event.pointerType === 'mouse') setHovered(false); }}>
                <title id={`${id}-title`}>Traffic over time</title>
                <desc id={`${id}-svg-description`}>Three rows of unconnected marks show offered, completed and rejected counts per time interval on a shared scale from zero to {integer(ceiling)}. Each mark is centered in its interval, not an event timestamp. Expand bucket inspection for exact values and keyboard access. {result.status === 'complete' ? 'Complete run.' : 'Partial run.'}</desc>
                {[0, 1, 2].flatMap((row) => [0, ceiling / 2, ceiling].map((n) => <line className="traffic-grid" key={`${row}-${n}`} x1="0" x2="800" y1={y(n, row)} y2={y(n, row)} />))}
                {hovered && <rect className="traffic-selection" x={x(bucket.startMs)} y="0" width={Math.max(0, x(bucket.endMs) - x(bucket.startMs))} height="300" />}
                {horizon > 0 && horizon < endMs && <line className="traffic-horizon" x1={x(horizon)} x2={x(horizon)} y1="0" y2="300" />}
              </svg>
              <div className="traffic-marks" aria-hidden="true">{series.flatMap((metric, row) => result[metric.key] === 0 ? [] : buckets.map((item) => <span key={`${metric.key}-${item.startMs}`} className={`traffic-dot ${metric.style}`} data-start={item.startMs} data-end={item.endMs} data-count={item[metric.key]} style={{ left: `${x((item.startMs + item.endMs) / 2) / 8}%`, top: `${y(item[metric.key], row) / 3}%` }} />))}</div>
              {hovered && <div className="traffic-tooltip" aria-hidden="true"><strong>{interval(bucket)}</strong>{series.map((item) => <span key={item.key}>{item.label} <b>{integer(bucket[item.key])}</b></span>)}</div>}
            </div>
          </div>
          <div className="traffic-x-ticks" aria-hidden="true"><span>0</span><span>{integer(Math.floor(endMs / 2))}</span><span>{integer(endMs)} ms</span></div>
          <figcaption className="traffic-chart-caption">Each mark is an interval count, placed at its midpoint{sourceBucketsPerInterval > 1 ? ` · up to ${sourceBucketsPerInterval} source buckets combined` : ''}. Hover or tap to inspect; tap again to dismiss.</figcaption>
        </figure> : <p className="traffic-empty">No traffic observations: the arrival window is empty.</p>}
      </div>
    </section>
    <details className="dashboard-disclosure traffic-inspect"><summary>Inspect traffic buckets <span>{buckets.length} displayed intervals</span></summary>
      {bucket && <><div className="traffic-inspection"><div className="traffic-interval"><span className="inspection-label">SELECTED INTERVAL</span><strong>{interval(bucket)}</strong><span>{bucketContext}</span></div>
        {series.map((item) => <div className={`inspection-value ${item.style}`} key={item.key}><span>{item.label}</span><strong>{integer(bucket[item.key])}</strong></div>)}
      </div>
      <label className="traffic-selector" htmlFor={`${id}-bucket`}>Inspect time bucket <span>{index + 1} of {buckets.length}</span>
        <input id={`${id}-bucket`} type="range" min="0" max={buckets.length - 1} value={index} aria-valuetext={`${description(bucket)}. ${bucketContext}`} onChange={(event) => setSelected(Number(event.target.value))} />
      </label></>}
      <details className="traffic-explainer"><summary>How to read this chart</summary><p>Offered counts arrivals; Completed counts successful route completions; Rejected counts terminal rejection at either stage. Counts are exact per half-open interval, not cumulative totals. Marks represent entire intervals, not event timestamps. Sparse runs show up to 32 source buckets; denser runs may combine adjacent buckets by addition to show at most 24 intervals. The original engine buckets are unchanged and listed below. Arrival window: [0, {integer(horizon)}) ms. {result.status === 'complete' ? 'Known idle time through the arrival horizon is included.' : 'Coverage ends at the stop timestamp plus 1 ms to include observed events there.'} Events during permitted drain are included. An interval crossing the horizon includes both periods; the horizon marker does not split its count. The final interval can be shorter than the displayed resolution.</p></details>
      <details className="traffic-data"><summary>Traffic data table ({sourceBuckets.length} source buckets)</summary>
        {sourceBucketsPerInterval > 1 && <table><caption>Displayed chart interval counts · each combines up to {sourceBucketsPerInterval} source buckets</caption><thead><tr><th scope="col">Interval (ms)</th>{series.map((item) => <th key={item.key} scope="col">{item.label}</th>)}</tr></thead>
          <tbody>{buckets.map((item) => <tr key={item.startMs}><th scope="row">[{integer(item.startMs)}, {integer(item.endMs)})</th><td>{integer(item.offered)}</td><td>{integer(item.completed)}</td><td>{integer(item.rejected)}</td></tr>)}</tbody>
        </table>}
        <table><caption>Exact traffic counts by half-open logical-time interval{result.status === 'complete' ? '' : ' — partial observations'}</caption><thead><tr><th scope="col">Interval (ms)</th>{series.map((item) => <th key={item.key} scope="col">{item.label}</th>)}</tr></thead>
          <tbody>{sourceBuckets.map((item) => <tr key={item.startMs}><th scope="row">[{integer(item.startMs)}, {integer(item.endMs)})</th><td>{integer(item.offered)}</td><td>{integer(item.completed)}</td><td>{integer(item.rejected)}</td></tr>)}</tbody>
        </table>
      </details>
    </details>
  </>;
}

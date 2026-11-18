import { useId, useState, type PointerEvent, type ReactNode } from 'react';
import type { RunResult, TrafficBucket } from '../../domain/types.js';
import { trafficPresentation } from './trafficPresentation.js';

const series = [
  { key: 'offered', label: 'Offered', style: 'traffic-offered' },
  { key: 'completed', label: 'Completed', style: 'traffic-completed' },
  { key: 'rejected', label: 'Rejected', style: 'traffic-rejected' },
] as const;
type SeriesKey = typeof series[number]['key'];
const integer = (n: number) => n.toLocaleString('en-US');
const interval = (b: TrafficBucket) => `[${integer(b.startMs)}, ${integer(b.endMs)}) ms`;
const description = (b: TrafficBucket) => `${interval(b)}: Offered ${integer(b.offered)}, Completed ${integer(b.completed)}, Rejected ${integer(b.rejected)}`;

export function TrafficChart({ result, children }: { result: RunResult; children?: ReactNode }) {
  const id = useId();
  const [selected, setSelected] = useState(0);
  const [inspecting, setInspecting] = useState(false);
  const [shown, setShown] = useState<'all' | SeriesKey>('all');
  const { endMs } = result.traffic;
  const { mode, buckets, intervalWidthMs } = trafficPresentation(result.traffic, result.offered);
  const index = Math.min(selected, Math.max(0, buckets.length - 1));
  const bucket = buckets[index];
  const peak = Math.max(1, ...buckets.flatMap((b) => series.map((s) => b[s.key])));
  const step = Math.max(1, Math.ceil(peak / 4));
  // Leave one integer tick above the data so peak strokes stay inside the plot.
  const ceiling = Math.ceil(peak / step) * step + step;
  const horizon = result.config.arrival.horizonMs;
  const context = bucket && (bucket.startMs < horizon && bucket.endMs > horizon ? 'Crosses arrival horizon' : bucket.startMs >= horizon ? 'After arrival horizon' : 'Within arrival window');
  const x = (time: number) => time / endMs * 800;
  const y = (count: number) => 240 - count / ceiling * 240;
  const ticks = [...new Set(Array.from({ length: 5 }, (_, i) => Math.floor(endMs * i / 4)))];
  const trace = (key: SeriesKey) => buckets.map((b, i) => `${i === 0 ? 'M' : 'L'} ${x(b.startMs)} ${y(b[key])} H ${x(b.endMs)}`).join(' ');
  const pointerIndex = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const time = Math.max(0, Math.min(endMs - 1, (event.clientX - bounds.left) / bounds.width * endMs));
    return Math.min(buckets.length - 1, Math.floor(time / intervalWidthMs));
  };
  const selectPointer = (event: PointerEvent<SVGSVGElement>) => {
    setSelected(pointerIndex(event)); setInspecting(true);
  };
  return <><section className="traffic-chart analytics-card" aria-labelledby={`${id}-heading`} onKeyDown={(event) => { if (event.key === 'Escape') setInspecting(false); }}>
    <div className="analytics-card-header"><div><span className="analytics-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M2 12h5l3-7 4 14 3-7h5" /></svg></span><div><p className="activity-kicker">SIMULATION TELEMETRY</p><h4 id={`${id}-heading`}>Request activity</h4></div></div><span className="traffic-resolution">UP TO {integer(intervalWidthMs)} MS / INTERVAL</span></div>
    <div className="traffic-card-body">
      <div className="activity-intro"><p className="traffic-subtitle">Requests per interval · exact observed counts</p><label className="activity-filter">Show series <select value={shown} onChange={(event) => setShown(event.target.value as 'all' | SeriesKey)}><option value="all">All</option>{series.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label></div>
      <ul className="activity-legend" aria-label="Observed run totals">{series.map((s) => <li key={s.key} className={s.style}><span className="activity-swatch" aria-hidden="true" /><span>{s.label}<small>{result[s.key] === 0 ? '0 in all intervals' : 'Observed run total'}</small></span><strong>{integer(result[s.key])}</strong></li>)}</ul>
      {result.status !== 'complete' && <p className="partial-notice">Partial observations only. Pending events are not counted. The final timestamp may have unprocessed events; zeros do not establish that the remaining workload was idle.</p>}
      {bucket ? <figure className="traffic-figure">
        <div className="activity-axis-title">REQUESTS / INTERVAL</div>
        <div className="activity-chart-grid">
          <div className="activity-y-labels" aria-hidden="true">{Array.from({ length: ceiling / step + 1 }, (_, i) => <span key={i} style={{ top: `${100 - i * step / ceiling * 100}%` }}>{integer(i * step)}</span>)}</div>
          <div className="activity-plot">
            <svg viewBox="0 0 800 240" preserveAspectRatio="none" role="img" aria-labelledby={`${id}-title`} aria-describedby={`${id}-chart-description`} onPointerMove={(event) => { if (event.pointerType === 'mouse') selectPointer(event); }} onPointerDown={(event) => { if (event.pointerType !== 'mouse' && inspecting && pointerIndex(event) === index) setInspecting(false); else selectPointer(event); }} onPointerLeave={(event) => { if (event.pointerType === 'mouse') setInspecting(false); }} onPointerCancel={() => setInspecting(false)}>
              <title id={`${id}-title`}>Traffic over time</title>
              <desc id={`${id}-chart-description`}>Exact offered, completed and rejected requests per interval. Use the interval selector and data table for exact counts. Steps represent whole intervals, not event timestamps.</desc>
              {horizon < endMs && <rect className="activity-drain" x={x(horizon)} y="0" width={800 - x(horizon)} height="240" />}
              {Array.from({ length: ceiling / step + 1 }, (_, i) => <line key={i} className="traffic-grid" x1="0" x2="800" y1={y(i * step)} y2={y(i * step)} />)}
              {ticks.slice(1, -1).map((time, i) => <line key={i} className="activity-grid-vertical" x1={x(time)} x2={x(time)} y1="0" y2="240" />)}
              {inspecting && <rect className="traffic-selection" x={x(bucket.startMs)} y="0" width={x(bucket.endMs) - x(bucket.startMs)} height="240" />}
              {horizon > 0 && horizon < endMs && <line className="traffic-horizon" x1={x(horizon)} x2={x(horizon)} y1="0" y2="240" />}
              {series.filter((s) => (shown === 'all' || shown === s.key) && result[s.key] > 0).map((s) => mode === 'steps'
                ? <g key={s.key}><path className={`activity-fill ${s.style}`} d={`${trace(s.key)} V 240 H 0 Z`} /><path className={`activity-trace ${s.style}`} d={trace(s.key)} /></g>
                : <g key={s.key} className={`activity-bars ${s.style}`}>{buckets.map((b) => { const width = (x(b.endMs) - x(b.startMs)) / 3; const slot = series.findIndex((item) => item.key === s.key); return b[s.key] > 0 ? <rect key={b.startMs} x={x(b.startMs) + width * slot + width * .1} y={y(b[s.key])} width={width * .8} height={240 - y(b[s.key])} rx="2" /> : null; })}</g>)}
            </svg>
            {inspecting && <div className="activity-tooltip" aria-hidden="true"><strong>{interval(bucket)}</strong><span>{integer(bucket.endMs - bucket.startMs)} ms · {context}</span>{series.map((s) => <span key={s.key}>{s.label} <b>{integer(bucket[s.key])}</b></span>)}</div>}
          </div>
        </div>
        <div className="activity-x-labels" aria-hidden="true">{ticks.map((time, i) => <span key={i} style={{ left: `${endMs > 0 ? time / endMs * 100 : 0}%` }}>{integer(time)}</span>)}</div>
        <div className="activity-time-label">SIMULATED TIME (MS)</div>
        <figcaption className="activity-caption">Arrival window [0, {integer(horizon)}) ms · Logical stop {integer(result.stopTimeMs)} ms · Coverage [0, {integer(endMs)}) ms.{horizon < endMs && ' Dashed marker: arrival horizon; shaded area: after arrival horizon.'} The last interval may be shorter. Hover or tap to inspect.</figcaption>
      </figure> : <p className="traffic-empty">{horizon === 0 && result.status === 'complete' ? 'No traffic observations: the arrival window is empty.' : 'No processed traffic observations.'}</p>}
    </div>
  </section>
    {children}
    <section className="traffic-inspection-panel analytics-card" aria-labelledby={`${id}-inspection-heading`} onKeyDown={(event) => { if (event.key === 'Escape') setInspecting(false); }}>
      <details className="traffic-inspection-disclosure"><summary id={`${id}-inspection-heading`}>Traffic inspection <span>Selected interval and exact data · {buckets.length} buckets</span></summary>
      <div className="traffic-card-body">
      {bucket && <div className="activity-inspector"><div className="activity-readout"><div><small>SELECTED INTERVAL</small><strong>{interval(bucket)}</strong><span>{integer(bucket.endMs - bucket.startMs)} ms · {context}</span></div>{series.map((s) => <div key={s.key} className={s.style}><small>{s.label}</small><strong>{integer(bucket[s.key])}</strong></div>)}</div>
        <label className="traffic-selector" htmlFor={`${id}-bucket`}>Inspect time bucket <span>{index + 1} of {buckets.length}</span><input id={`${id}-bucket`} type="range" min="0" max={buckets.length - 1} value={index} aria-valuetext={`${description(bucket)}. ${context}`} onChange={(event) => { setSelected(Number(event.target.value)); setInspecting(true); }} /></label></div>}
      <details className="traffic-explainer"><summary>How to read this chart</summary><p>Offered counts processed arrivals; Completed counts successful database completions; Rejected counts terminal admission rejections. Bars and steps show exact counts for whole half-open intervals, not individual event times or rates. A bucket crossing the arrival horizon includes both periods. {result.status === 'complete' ? 'Known idle time through the arrival horizon is included.' : 'Coverage ends at the stop timestamp plus 1 ms; the final timestamp may be incomplete.'}</p></details>
      <details className="traffic-data"><summary>Traffic data table ({buckets.length} source buckets)</summary><table><caption>Exact traffic counts by half-open logical-time interval{result.status === 'complete' ? '' : ' — partial observations'}</caption><thead><tr><th scope="col">Interval (ms)</th>{series.map((s) => <th key={s.key} scope="col">{s.label}</th>)}</tr></thead><tbody>{buckets.map((b) => <tr key={b.startMs}><th scope="row">[{integer(b.startMs)}, {integer(b.endMs)})</th><td>{integer(b.offered)}</td><td>{integer(b.completed)}</td><td>{integer(b.rejected)}</td></tr>)}</tbody></table></details>
    </div>
    </details>
  </section></>;
}

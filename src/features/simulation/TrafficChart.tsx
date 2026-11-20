import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { RunResult, TrafficBucket } from '../../domain/types.js';
import { trafficPresentation, trafficScale, type TrafficRateWindow } from './trafficPresentation.js';
import { Outcomes } from './ResultsDashboard.js';

const allSeries = [
  { key: 'offered', label: 'Offered', style: 'traffic-offered' },
  { key: 'completed', label: 'Completed', style: 'traffic-completed' },
  { key: 'rejected', label: 'Rejected', style: 'traffic-rejected' },
  { key: 'failed', label: 'Failed', style: 'traffic-failed' },
] as const;
type Series = typeof allSeries[number];
type SeriesKey = Series['key'];
export type ChartView = 'rate' | 'counts' | 'bars' | 'pie';
type Inspection = 'rate' | 'source' | null;
const integer = (n: number) => n.toLocaleString('en-US');
const number = (n: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 }).format(n);
const interval = (b: TrafficBucket) => `[${integer(b.startMs)}, ${integer(b.endMs)}) ms`;
const description = (b: TrafficBucket, series: readonly Series[]) => `${interval(b)}: ${series.map((s) => `${s.label} ${integer(b[s.key])}`).join(', ')}`;
const rateDescription = (w: TrafficRateWindow, series: readonly Series[]) => `${interval(w)}, ${integer(w.durationMs)} ms: ${series.map((s) => `${s.label} ${number(w.rates[s.key])} requests/s (${integer(w[s.key])} requests)`).join(', ')}`;

export function TrafficChart({ result, children, preferredView, onViewChange }: { result: RunResult; children?: ReactNode; preferredView?: ChartView | null | undefined; onViewChange?: ((view: ChartView) => void) | undefined }) {
  const hasOutages = result.api.outage !== null || result.database.outage !== null;
  const series = allSeries.filter((s) => s.key !== 'failed' || hasOutages);
  const id = useId();
  const [view, setView] = useState<ChartView>(() => preferredView ?? 'rate');
  const [selected, setSelected] = useState(0);
  const [selectedRate, setSelectedRate] = useState(0);
  const [inspecting, setInspecting] = useState<Inspection>(null);
  const [announceInspection, setAnnounceInspection] = useState(false);
  const [shown, setShown] = useState<'all' | SeriesKey>('all');
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 800, height: 260 });
  const { sourceBuckets: buckets, rateWindows, nominalWindowMs, omittedPartialBucket, isSparse } = trafficPresentation(result);
  const { endMs, bucketWidthMs } = result.traffic;
  const horizon = result.config.arrival.horizonMs;
  const index = Math.min(selected, Math.max(0, buckets.length - 1));
  const rateIndex = Math.min(selectedRate, Math.max(0, rateWindows.length - 1));
  const bucket = buckets[index];
  const window = rateWindows[rateIndex];
  const hasChart = buckets.length > 0 && (view !== 'rate' || rateWindows.length > 0);

  // Presentation geometry only: resizing never changes observations or execution.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const width = Math.max(16, Math.round(entry.contentRect.width));
      const height = Math.max(16, Math.round(entry.contentRect.height));
      setSize((previous) => previous.width === width && previous.height === height ? previous : { width, height });
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, [hasChart, view]);

  const context = (b: TrafficBucket) => b.startMs < horizon && b.endMs > horizon
    ? 'Crosses arrival horizon' : b.startMs >= horizon ? 'After arrival horizon' : 'Within arrival window';
  const isIncomplete = (b: TrafficBucket) => omittedPartialBucket?.startMs === b.startMs && omittedPartialBucket.endMs === b.endMs;
  const values = view === 'rate' ? rateWindows.map((w) => w.rates) : buckets;
  const peak = Math.max(0, ...values.flatMap((b) => series.map((s) => b[s.key])));
  const { ceiling, ticks: yTicks } = trafficScale(peak, view !== 'rate');
  // A rate marker represents its window end. Trim only the unplotted prefix;
  // retain a nonzero domain when there is just one observation at the end.
  const firstRateEnd = rateWindows[0]?.endMs ?? 0;
  const domainStart = view === 'rate' && firstRateEnd < endMs ? firstRateEnd : 0;
  const domainSpan = Math.max(1, endMs - domainStart);
  const x = (time: number) => 4 + (time - domainStart) / domainSpan * (size.width - 8);
  const clippedX = (time: number) => x(Math.max(domainStart, Math.min(endMs, time)));
  const y = (value: number) => size.height - 4 - value / ceiling * (size.height - 8);
  const ticks = [...new Set(Array.from({ length: 5 }, (_, i) => domainStart + Math.floor(domainSpan * i / 4)))];
  const trace = (key: SeriesKey) => rateWindows.map((w, i) => `${i === 0 ? 'M' : 'L'} ${x(w.endMs)} ${y(w.rates[key])}`).join(' ');
  const inspected = inspecting === 'rate' ? window : inspecting === 'source' ? bucket : undefined;
  const pointerIndex = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const svgX = (event.clientX - bounds.left) / bounds.width * size.width;
    const time = Math.max(domainStart, Math.min(endMs, domainStart + (svgX - 4) / (size.width - 8) * domainSpan));
    if (view !== 'rate') return Math.min(buckets.length - 1, Math.floor(Math.min(endMs - 1, time) / bucketWidthMs));
    let nearest = 0;
    for (let i = 1; i < rateWindows.length; i++) {
      const candidate = rateWindows[i];
      const current = rateWindows[nearest];
      if (candidate && current && Math.abs(candidate.endMs - time) < Math.abs(current.endMs - time)) nearest = i;
    }
    return nearest;
  };
  const selectPointer = (event: PointerEvent<SVGSVGElement>) => {
    const next = pointerIndex(event);
    if (view === 'rate') setSelectedRate(next); else setSelected(next);
    setInspecting(view === 'rate' ? 'rate' : 'source');
  };
  const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') setInspecting(null); };
  const readout = inspected && <div className="activity-tooltip" aria-hidden="true">
    <small>{inspecting === 'rate' ? 'OBSERVED RATE WINDOW' : 'EXACT SOURCE BUCKET'}</small>
    <strong>{interval(inspected)}</strong><span>{integer(inspected.endMs - inspected.startMs)} ms · {context(inspected)}</span>
    {inspecting === 'rate' && nominalWindowMs !== null && inspected.endMs - inspected.startMs < nominalWindowMs && <span>Shortened window · actual duration used</span>}
    {isIncomplete(inspected) && <span>Incomplete final source bucket</span>}
    {series.map((s) => <span key={s.key}>{s.label} <b>{inspecting === 'rate' && window ? `${number(window.rates[s.key])} requests/s` : integer(inspected[s.key])}</b>{inspecting === 'rate' && <small>{integer(inspected[s.key])} requests</small>}</span>)}
  </div>;

  return <>
    <section className="traffic-chart analytics-card" aria-labelledby={`${id}-heading`} onKeyDown={dismiss} data-view={view}>
      <div className="analytics-card-header">
        <div><span className="analytics-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M2 12h5l3-7 4 14 3-7h5" /></svg></span><div><p className="activity-kicker">SIMULATION TELEMETRY</p><h4 id={`${id}-heading`}>Request activity</h4></div></div>
        <span className="traffic-resolution">{view === 'rate' ? `UP TO ${integer(nominalWindowMs ?? 0)} MS / WINDOW` : view === 'pie' ? 'OFFERED COHORT' : `${integer(bucketWidthMs)} MS SOURCE RESOLUTION`}</span>
        <label className="activity-filter chart-type">Chart type <select value={view} onChange={(event) => { const value = event.target.value; if (value === 'rate' || value === 'counts' || value === 'bars' || value === 'pie') { setView(value); onViewChange?.(value); } setInspecting(null); }}><option value="rate">Rate trend</option><option value="bars">Interval counts</option><option value="counts">Activity heatmap</option><option value="pie">Pie chart</option></select></label>
      </div>
      <div className="traffic-card-body">
        <div className="activity-intro">
          <p className="traffic-subtitle">{view === 'rate' ? `Observed rates · up to ${integer(nominalWindowMs ?? 0)} ms / window` : view === 'pie' ? 'Observed outcomes · offered cohort' : `Exact source intervals · up to ${integer(bucketWidthMs)} ms`}</p>
          <div className="activity-controls">
            {view !== 'pie' && <label className="activity-filter">Show series <select value={shown} onChange={(event) => { const value = event.target.value; if (value === 'all' || value === 'offered' || value === 'completed' || value === 'rejected' || value === 'failed') setShown(value); }}><option value="all">All</option>{series.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>}
          </div>
        </div>
        {view !== 'pie' && <div className={view === 'counts' ? 'activity-summary' : 'activity-series-summary'}>
          <ul className="activity-legend" aria-label="Observed run totals">{series.map((s) => <li key={s.key} className={s.style}><span className="activity-swatch" aria-hidden="true" /><span>{s.label}<small>Run total</small></span><strong>{integer(result[s.key])}</strong></li>)}</ul>
          {view === 'counts' && <div className="activity-bucket-summary" aria-live={announceInspection ? 'polite' : 'off'} aria-atomic="true">
            {inspected && <div className="activity-tooltip activity-bucket-details"><div><small>EXACT SOURCE BUCKET</small> <strong>{interval(inspected)}</strong>{isIncomplete(inspected) && <span> · Incomplete</span>}</div><div className="activity-bucket-counts">{series.map((s) => <span key={s.key}>{s.label} <b>{integer(inspected[s.key])}</b></span>)}</div></div>}
          </div>}
        </div>}
        {result.status !== 'complete' && <p className="partial-notice">Partial observations only. Pending events are not counted. The final source bucket may be incomplete and is excluded from rates; its processed counts remain available in Activity timeline and Traffic inspection.</p>}
        {view === 'rate' && isSparse && buckets.length > 0 && <p className="traffic-guidance">Sparse observations: markers show window averages, not sustained throughput. Use Activity timeline to inspect the detail.</p>}
        {view === 'pie' ? <div className="activity-pie"><Outcomes result={result} /></div> : hasChart ? <figure className="traffic-figure">
          <div className="activity-axis-title">{view === 'rate' ? 'REQUESTS / SECOND' : view === 'bars' ? 'REQUESTS / INTERVAL' : 'SOURCE BUCKET ACTIVITY'}</div>
          <div className="activity-chart-grid">
            <div className="activity-y-labels" aria-hidden="true">{view !== 'counts' ? yTicks.map((tick) => <span key={tick} style={{ top: `${y(tick) / size.height * 100}%` }}>{number(tick)}</span>) : series.map((item, i) => <span key={item.key} style={{ top: `${(i + 0.5) / series.length * 100}%` }}>{item.label}</span>)}</div>
            <div className="activity-plot">
              <svg ref={svgRef} viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" role="img" aria-labelledby={`${id}-title`} aria-describedby={`${id}-chart-description`}
                onPointerMove={(event) => { if (event.pointerType === 'mouse') { setAnnounceInspection(false); selectPointer(event); } }}
                onPointerDown={(event) => { setAnnounceInspection(event.pointerType !== 'mouse'); const kind = view === 'rate' ? 'rate' : 'source'; if (event.pointerType !== 'mouse' && inspecting === kind && pointerIndex(event) === (view === 'rate' ? rateIndex : index)) setInspecting(null); else selectPointer(event); }}
                onPointerLeave={(event) => { if (event.pointerType === 'mouse') setInspecting(null); }} onPointerCancel={() => setInspecting(null)}>
                <title id={`${id}-title`}>Traffic over time</title>
                <defs><pattern id={`${id}-partial-hatch`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#ffd5a5" strokeWidth="2" /></pattern></defs>
                <desc id={`${id}-chart-description`}>{view === 'rate'
                  ? 'Observed requests per second over whole source buckets. Each marker is at its window end. Straight connections guide the eye; intermediate values are not observations. Rolling windows can overlap and their counts must not be summed. Use Traffic inspection for keyboard window selection and exact source counts.'
                  : view === 'bars' ? 'Grouped bars show exact counts per source interval. Use Traffic inspection for the numerical table.' : `${series.length === 3 ? 'Three' : 'Four'} rows show exact counts in half-open source buckets. Shading shows relative count within each series; empty cells indicate zero processed events. Bucket shading does not locate individual events. Use Traffic inspection for exact counts.`}</desc>
                {horizon < endMs && <rect className="activity-drain" x={clippedX(horizon)} y="0" width={x(endMs) - clippedX(horizon)} height={size.height} />}
                {view === 'rate' && omittedPartialBucket && <rect className="activity-incomplete" x={clippedX(omittedPartialBucket.startMs)} y="0" width={x(endMs) - clippedX(omittedPartialBucket.startMs)} height={size.height} />}
                {view !== 'counts' && yTicks.map((tick) => <line key={tick} className="traffic-grid" x1="4" x2={size.width - 4} y1={y(tick)} y2={y(tick)} />)}
                {view !== 'counts' && ticks.map((tick) => <line key={tick} className="traffic-grid traffic-grid-vertical" x1={x(tick)} x2={x(tick)} y1="4" y2={size.height - 4} />)}
                {view === 'rate' && domainStart === 0 && rateWindows[0] && <rect className="activity-startup" x="4" y="0" width={x(rateWindows[0].endMs) - 4} height={size.height} />}
                {horizon > domainStart && horizon < endMs && <line className="traffic-horizon" x1={x(horizon)} x2={x(horizon)} y1="0" y2={size.height} />}
                {series.filter((s) => shown === 'all' || shown === s.key).map((s) => {
                  const row = series.findIndex((item) => item.key === s.key);
                  const max = Math.max(1, ...buckets.map((item) => item[s.key]));
                  return <g key={s.key} className={s.style}>
                  {view === 'rate' && !isSparse && <path className={`activity-trace ${s.style}`} d={trace(s.key)} />}
                  {view === 'counts' && buckets.map((b) => {
                    return <rect key={b.startMs} className={`activity-cell ${s.style}`} data-start-ms={b.startMs} data-end-ms={b.endMs} data-count={b[s.key]} x={x(b.startMs)} y={row * size.height / series.length + 4} width={Math.max(0, x(b.endMs) - x(b.startMs) - 1)} height={size.height / series.length - 8} style={{ fillOpacity: b[s.key] === 0 ? 0.08 : 0.3 + 0.7 * b[s.key] / max }} />;
                  })}
                  {view === 'bars' && buckets.map((b) => {
                    const width = (x(b.endMs) - x(b.startMs)) / series.length;
                    return <rect key={b.startMs} className={`activity-bar ${s.style}`} data-start-ms={b.startMs} data-end-ms={b.endMs} data-count={b[s.key]} x={x(b.startMs) + row * width} y={y(b[s.key])} width={Math.max(0, width - 0.3)} height={Math.max(0, y(0) - y(b[s.key]))} />;
                  })}
                  {view === 'rate' && rateWindows.map((w) => {
                    const cx = x(w.endMs), cy = y(w.rates[s.key]);
                    const attributes = { className: `activity-point${isSparse || (inspecting === 'rate' && window === w) ? ' is-visible' : ''}`, 'data-time-ms': w.endMs, 'data-value': w.rates[s.key], 'data-start-ms': w.startMs, 'data-count': w[s.key] };
                    return s.key === 'offered' ? <circle key={w.endMs} {...attributes} cx={cx} cy={cy} r="3" />
                      : s.key === 'completed' ? <rect key={w.endMs} {...attributes} x={cx - 3} y={cy - 3} width="6" height="6" />
                      : s.key === 'failed' ? <path key={w.endMs} {...attributes} d={`M ${cx} ${cy - 4} L ${cx + 4} ${cy} L ${cx} ${cy + 4} L ${cx - 4} ${cy} Z`} />
                        : <path key={w.endMs} {...attributes} d={`M ${cx} ${cy - 3} L ${cx + 3} ${cy + 3} L ${cx - 3} ${cy + 3} Z`} />;
                  })}
                </g>; })}
                {view !== 'rate' && omittedPartialBucket && <rect className="partial-bucket-hatch" x={x(omittedPartialBucket.startMs)} y="0" width={x(omittedPartialBucket.endMs) - x(omittedPartialBucket.startMs)} height={size.height} fill={`url(#${id}-partial-hatch)`} opacity=".6" pointerEvents="none" />}
                {inspected && <rect className="traffic-selection" x={clippedX(inspected.startMs)} y="0" width={clippedX(inspected.endMs) - clippedX(inspected.startMs)} height={size.height} />}
              </svg>
              {view !== 'counts' && readout}
            </div>
          </div>
          <div className="activity-x-labels" aria-hidden="true">{ticks.map((time, i) => <span key={i} style={{ left: `${x(time) / size.width * 100}%` }}>{integer(time)}</span>)}</div>
          <div className="activity-time-label">SIMULATED TIME (MS){domainStart > 0 && ` · FROM ${integer(domainStart)} MS`}</div>
          <figcaption className="activity-caption"><details><summary>Chart details</summary>
            Arrival window [0, {integer(horizon)}) ms · Logical stop {integer(result.stopTimeMs)} ms · Coverage [0, {integer(endMs)}) ms.
            {horizon < endMs && (horizon > domainStart ? ' Dashed marker: arrival horizon; shaded area: drain.' : ' Shaded area: drain; arrival horizon precedes the displayed range.')}
            {view === 'rate' ? ` Rates average preceding windows of up to ${integer(nominalWindowMs ?? 0)} ms. The displayed time axis starts at ${integer(domainStart)} ms; earlier observations remain available in Traffic inspection. No rate is extended backward. Connections are visual guides.` : view === 'bars' ? ' Bars show exact counts in source intervals; the final interval may be shorter.' : ' Cells cover exact source intervals; shading is relative within each row. Empty cells mean zero processed events. The final bucket may be shorter.'}
            {view === 'rate' && omittedPartialBucket && ' Final source bucket excluded from rates.'} Hover or tap to inspect.
            {view !== 'rate' && omittedPartialBucket && ' Hatching marks the potentially incomplete final bucket.'}
          </details></figcaption>
        </figure> : <p className="traffic-empty">{buckets.length > 0 ? 'Not enough fully observed time for a rate. Exact processed counts are available in Activity timeline and Traffic inspection.' : horizon === 0 && result.status === 'complete' ? 'No traffic observations: the arrival window is empty.' : 'No processed traffic observations.'}</p>}
      </div>
    </section>
    {children}
    <section className="traffic-inspection-panel analytics-card" aria-labelledby={`${id}-inspection-heading`} onKeyDown={dismiss}>
      <details className="traffic-inspection-disclosure"><summary id={`${id}-inspection-heading`}>Traffic inspection <span>Selected windows and exact data · {buckets.length} source buckets</span></summary>
        <div className="traffic-card-body">
          {view === 'rate' && window && <div className="activity-inspector activity-rate-inspector">
            <div className="activity-readout"><div><small>SELECTED RATE WINDOW</small><strong>{interval(window)}</strong><span>{integer(window.durationMs)} ms · {context(window)}{window.durationMs < (nominalWindowMs ?? 0) && ' · Shortened window'}</span></div>{series.map((s) => <div key={s.key} className={s.style}><small>{s.label}</small><strong>{number(window.rates[s.key])}<small>requests/s</small></strong><span>{integer(window[s.key])} requests</span></div>)}</div>
            <label className="traffic-selector" htmlFor={`${id}-window`}>Inspect rate window <span>{rateIndex + 1} of {rateWindows.length}</span><input id={`${id}-window`} type="range" min="0" max={rateWindows.length - 1} value={rateIndex} aria-valuetext={`${rateDescription(window, series)}. ${context(window)}`} onChange={(event) => { setSelectedRate(Number(event.target.value)); setInspecting('rate'); }} /></label>
          </div>}
          {bucket && <div className="activity-inspector activity-source-inspector">
            <div className="activity-readout"><div><small>EXACT SOURCE BUCKET</small><strong>{interval(bucket)}</strong><span>{integer(bucket.endMs - bucket.startMs)} ms · {context(bucket)}{isIncomplete(bucket) && ' · Incomplete final source bucket'}</span></div>{series.map((s) => <div key={s.key} className={s.style}><small>{s.label}</small><strong>{integer(bucket[s.key])}</strong></div>)}</div>
            <label className="traffic-selector" htmlFor={`${id}-bucket`}>Inspect time bucket <span>{index + 1} of {buckets.length}</span><input id={`${id}-bucket`} type="range" min="0" max={buckets.length - 1} value={index} aria-valuetext={`${description(bucket, series)}. ${context(bucket)}${isIncomplete(bucket) ? '. Incomplete final source bucket' : ''}`} onChange={(event) => { setAnnounceInspection(false); setSelected(Number(event.target.value)); setInspecting('source'); }} /></label>
          </div>}
          <details className="traffic-explainer"><summary>How to read this chart</summary>
            {hasOutages && <p>Failed counts accepted requests lost at a service failure, separately from admission rejections. A failure can end several active and queued requests at the same logical timestamp. Buckets retain their exact total without locating events inside an interval.</p>}
            <p>Offered counts processed arrivals; Completed counts successful database completions; Rejected counts terminal admission rejections. Rate trend divides exact counts by the actual window duration in seconds. Windows contain whole source buckets and end at their markers; no event times inside a source bucket are inferred. Straight connections guide the eye, not intermediate measurements. Overlapping window counts must not be summed. The nominal window targets one fifth of the covered arrival period, rounds upward to a 1, 2, 5 time duration and then to whole source buckets, and is limited to the available data. At most 24 window observations are plotted. A shortened final window uses its actual duration. Sparse runs use markers only; high short-window rates do not imply sustained throughput. Activity timeline and the table retain every source bucket. A bucket or window crossing the arrival horizon includes both periods; trailing rates may remain nonzero into drain. {result.status === 'complete' ? 'Known idle time through the arrival horizon is included.' : 'Coverage ends at the stop timestamp plus 1 ms. The final source bucket may be incomplete and is excluded from rates, while all processed counts remain inspectable.'}</p>
          </details>
          <details className="traffic-data"><summary>Traffic data table ({buckets.length} source buckets)</summary><table><caption>Exact traffic counts by half-open logical-time interval{result.status === 'complete' ? '' : ' — partial observations'}</caption><thead><tr><th scope="col">Interval (ms)</th>{series.map((s) => <th key={s.key} scope="col">{s.label}</th>)}</tr></thead><tbody>{buckets.map((b) => <tr key={b.startMs}><th scope="row">[{integer(b.startMs)}, {integer(b.endMs)})</th>{series.map((s) => <td key={s.key}>{integer(b[s.key])}</td>)}</tr>)}</tbody></table></details>
        </div>
      </details>
    </section>
  </>;
}

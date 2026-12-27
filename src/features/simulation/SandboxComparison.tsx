import { useRef } from 'react';
import { compareExperiments, experimentMetrics, isCompleteExperimentResult, type ExperimentMetric, type ExperimentRun } from './experimentComparison.js';

const number = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 7 });
const signedNumber = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 7, signDisplay: 'exceptZero' });
const metricNote = 'Outcome shares use all offered requests. Outcomes, peak waiting, and latency include drain. Latency covers completed requests, and queue wait covers requests that started service. Throughput counts completions per second inside the arrival window. Utilization uses configured slot time, including downtime, and mean queue length is time-weighted over the arrival window.';

function displayMetric(value: number | null, unit: ExperimentMetric['unit'], delta = false): string {
  if (value === null) return 'Unavailable';
  const format = delta ? signedNumber : number;
  if (unit === 'share') return `${format.format(value * 100)}${delta ? ' pp' : '%'}`;
  const amount = unit === 'count' && !delta ? value.toLocaleString('en-US') : format.format(value);
  return unit === 'count' ? amount : `${amount} ${unit}`;
}

function displaySetting(value: string | number | null | undefined): string {
  if (value === undefined) return 'Absent';
  if (Object.is(value, -0)) return '-0';
  return String(value);
}

function RunMetadata({ label, run }: { label: string; run: ExperimentRun }) {
  const { config, engineVersion, observedUntilMs } = run.result;
  return <p className="result-caption"><strong>{label} · Run {run.runId}</strong> · Engine {engineVersion} · Model {config.modelVersion} · Seed {config.seed} · Arrival window [0, {config.arrival.horizonMs}) ms · Observed through {observedUntilMs} ms</p>;
}

export function SandboxComparison({ baseline, latest, active, failed, onBaselineChange }: {
  baseline: ExperimentRun | null;
  latest: ExperimentRun | null;
  active: boolean;
  failed: boolean;
  onBaselineChange: (run: ExperimentRun | null) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const isPinned = baseline !== null && baseline.runId === latest?.runId;
  const canPin = latest !== null && !isPinned && isCompleteExperimentResult(latest.result);
  const comparison = baseline && latest && !isPinned ? compareExperiments(baseline, latest) : null;
  const status = !baseline ? (canPin ? 'Set this completed run as a baseline.' : 'Complete a run to set a baseline.')
    : active ? 'Baseline retained. Waiting for this run to finish.'
    : failed ? 'Baseline retained. This run ended without a result.'
    : !comparison ? 'Baseline retained. Start another simulation to compare.'
    : comparison.reasons.length > 0 ? `Metric comparison unavailable. ${comparison.reasons.join(' ')}`
    : 'Comparison ready.';

  const changeBaseline = (run: ExperimentRun | null) => {
    heading.current?.focus();
    onBaselineChange(run);
  };

  return <section className="panel sandbox-comparison" aria-labelledby="sandbox-comparison-title">
    <h2 id="sandbox-comparison-title" ref={heading} tabIndex={-1}>Experiment comparison</h2>
    <p className="result-caption" role="status" aria-label="Experiment comparison status" aria-atomic="true">{status}</p>
    {(canPin || baseline) && <div className="runner-actions">
      {canPin && <button type="button" onClick={() => changeBaseline(latest)}>{baseline ? 'Replace baseline' : 'Set as baseline'}</button>}
      {baseline && <button type="button" onClick={() => changeBaseline(null)}>Clear baseline</button>}
    </div>}
    {baseline && <RunMetadata label="Baseline" run={baseline} />}
    {latest && !isPinned && <RunMetadata label="Latest" run={latest} />}
    {baseline && !isPinned && <details key={baseline.runId}>
      <summary>Inspect baseline metrics</summary>
      <p className="result-caption" id="sandbox-baseline-metrics-note">{metricNote}</p>
      <table className="investigation-table" aria-describedby="sandbox-baseline-metrics-note">
        <caption>Baseline run metrics</caption>
        <thead><tr><th scope="col">Metric</th><th scope="col">Value</th></tr></thead>
        <tbody>{experimentMetrics.map(({ label, unit, read }) => <tr key={label}>
          <th scope="row">{label}</th><td>{displayMetric(read(baseline.result), unit)}</td>
        </tr>)}</tbody>
      </table>
    </details>}
    {comparison && <>
      {comparison.differences.length > 0 ? <table className="investigation-table">
        <caption>Submitted configuration differences</caption>
        <thead><tr><th scope="col">Setting</th><th scope="col">Baseline</th><th scope="col">Latest</th></tr></thead>
        <tbody>{comparison.differences.map(({ path, baseline, latest }) => <tr key={path}>
          <th scope="row"><code>{path}</code></th><td>{displaySetting(baseline)}</td><td>{displaySetting(latest)}</td>
        </tr>)}</tbody>
      </table> : <p className="result-caption">The submitted configurations match exactly.</p>}
      {comparison.changedServiceTiming.length > 0 && <p className="result-caption">Service-time settings changed for {comparison.changedServiceTiming.join(' and ')}.</p>}
      {comparison.stochasticArrivals && <p className="result-caption">Stochastic arrivals replay within the same engine build and browser runtime when the seed and exact arrival settings match and both runs complete.</p>}
      {comparison.stochasticService && <p className="result-caption">Stochastic service durations are sampled at service starts. Changes to service starts or distributions can change which draws reach each request. These results describe this run pair.</p>}
      {comparison.metrics.length > 0 && <>
        {comparison.differences.length > 1 && <p className="result-caption">Several configuration values changed. Change one setting at a time to isolate its effect.</p>}
        <p className="result-caption" id="sandbox-comparison-metrics-note">{metricNote}</p>
        <table className="investigation-table" aria-describedby="sandbox-comparison-metrics-note">
          <caption>Run metrics · Change is latest minus baseline</caption>
          <thead><tr><th scope="col">Metric</th><th scope="col">Baseline</th><th scope="col">Latest</th><th scope="col">Change</th></tr></thead>
          <tbody>{comparison.metrics.map((row) => <tr key={row.label}>
            <th scope="row">{row.label}</th><td>{displayMetric(row.baseline, row.unit)}</td><td>{displayMetric(row.latest, row.unit)}</td><td>{displayMetric(row.delta, row.unit, true)}</td>
          </tr>)}</tbody>
        </table>
        <p className="result-caption">pp means percentage points. A change is unavailable when either run has no sample or denominator for that metric.</p>
      </>}
    </>}
  </section>;
}

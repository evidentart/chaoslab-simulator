import { useEffect, useRef, useState } from 'react';
import type { RunState, SimulationRunController } from '../../application/simulation-run.js';
import type { RunResult } from '../../domain/types.js';
import { createBrowserSimulationController } from '../../infrastructure/worker/worker-client.js';
import { earlierRecoveryAtMs, incidentRecoveryAtMs, investigationScenarios, isCompleteInvestigationRun } from './investigation.js';
import { TrafficChart } from './TrafficChart.js';

const hypotheses = [
  { label: 'A traffic surge', feedback: 'Offered traffic stayed steady through the drop in completions. Check which service stopped admitting requests.' },
  { label: 'The API ran out of capacity', feedback: 'Every offered request was accepted at the API stage, and none waited for an API slot. Check what happened at the database handoff.' },
  { label: 'The database became unavailable', feedback: 'The database lost work already in progress at failure. Subsequent API handoffs were rejected while the database was down.' },
];

const count = (value: number) => value.toLocaleString('en-US');
const ms = (value: number | null | undefined) => value == null ? 'Unavailable' : `${count(value)} ms`;
const share = (result: RunResult) => (100 * result.completed / result.offered).toFixed(2);

function Comparison({ incident, replay }: { incident: RunResult; replay: RunResult }) {
  const completedDelta = replay.completed - incident.completed;
  const shareDelta = ((100 * completedDelta) / incident.offered).toFixed(2);
  const rows = [
    ['Offered', count(incident.offered), count(replay.offered)],
    ['Completed', count(incident.completed), count(replay.completed)],
    ['Completed share', `${share(incident)}%`, `${share(replay)}%`],
    ['Rejected', count(incident.rejected), count(replay.rejected)],
    ['Failed', count(incident.failed), count(replay.failed)],
    ['Database downtime', ms(incident.database.outage?.windowDowntimeMs), ms(replay.database.outage?.windowDowntimeMs)],
  ];
  return <section aria-labelledby="investigation-comparison">
    <h3 id="investigation-comparison">What changed?</h3>
    <table className="investigation-table">
      <caption>Request outcomes through drain and database downtime during the arrival window</caption>
      <thead><tr><th scope="col">Metric</th><th scope="col">Incident</th><th scope="col">Earlier recovery</th></tr></thead>
      <tbody>{rows.map(([label, before, after]) => <tr key={label}><th scope="row">{label}</th><td>{before}</td><td>{after}</td></tr>)}</tbody>
    </table>
    <p className="result-caption">Engine {incident.engineVersion} · Model {incident.config.modelVersion} · Seed {incident.config.seed} · Arrival window [0, {count(incident.observedUntilMs)}) ms</p>
    <p><strong>{count(completedDelta)} more requests completed</strong>, an increase of {shareDelta} percentage points. Earlier recovery reduced the time during which new handoffs were rejected. The work lost when the database failed stayed lost.</p>
    <p>Mean latency for completed requests was {ms(incident.latencyMs.mean)} in the incident and {ms(replay.latencyMs.mean)} after earlier recovery. That average only describes successful requests. The simulation measures the benefit of shorter downtime. Recovery cost, durability, and failover safety are outside this model.</p>
  </section>;
}

export function InvestigationPanel({ onExit }: { onExit: () => void }) {
  const [run, setRun] = useState<RunState | null>(null);
  const [baseline, setBaseline] = useState<RunResult | null>(null);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [hypothesis, setHypothesis] = useState<number | null>(null);
  const [prediction, setPrediction] = useState('');
  const controllerRef = useRef<SimulationRunController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const evidenceHeading = useRef<HTMLHeadingElement>(null);
  const incidentStatus = useRef<HTMLParagraphElement>(null);
  const replayStatus = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const controller = createBrowserSimulationController();
    controllerRef.current = controller;
    setRun(controller.getState());
    const unsubscribe = controller.subscribe(setRun);
    heading.current?.focus();
    return () => {
      unsubscribe();
      controllerRef.current = null;
      controller.dispose();
    };
  }, []);

  useEffect(() => {
    if (evidenceOpen) evidenceHeading.current?.focus();
  }, [evidenceOpen]);

  const result = run?.result ?? null;
  const incident = baseline ?? (isCompleteInvestigationRun(result, 'incident') ? result : null);
  const replay = baseline && isCompleteInvestigationRun(result, 'replay') ? result : null;
  const active = run?.status === 'starting' || run?.status === 'running' || run?.status === 'cancelling';
  const status = run?.status === 'cancelling' ? 'Cancelling simulation…'
    : active ? 'Running simulation…'
    : run?.status === 'cancelled' ? 'Run cancelled. Try the run again.'
    : run?.status === 'truncated' ? 'Run reached a simulation limit. Try the run again.'
    : run?.status === 'error' ? 'Simulation failed. Try the run again.'
    : run?.status === 'complete' && !(baseline ? replay : incident) ? 'The run returned unexpected results. Try the run again.'
    : replay ? 'Replay complete. The comparison is ready.'
    : incident ? 'Incident complete. Request activity is ready.' : '';

  const startIncident = () => {
    incidentStatus.current?.focus();
    controllerRef.current?.start(investigationScenarios.incident);
  };
  const startReplay = () => {
    if (!incident || !prediction) return;
    replayStatus.current?.focus();
    setBaseline(incident);
    controllerRef.current?.start(investigationScenarios.replay);
  };
  const cancel = (statusElement: HTMLParagraphElement | null) => {
    statusElement?.focus();
    controllerRef.current?.cancel();
  };
  const restart = () => {
    controllerRef.current?.reset();
    setBaseline(null);
    setEvidenceOpen(false);
    setHypothesis(null);
    setPrediction('');
    heading.current?.focus();
  };

  return <section className="panel investigation" aria-labelledby="investigation-title">
    <h1 id="investigation-title" ref={heading} tabIndex={-1}>Why did successful API requests drop?</h1>
    <div className="runner-actions investigation-navigation">
      <button type="button" onClick={onExit}>Return to simulator</button>
      {incident && <button type="button" onClick={restart}>Restart investigation</button>}
    </div>
    <p className="panel-intro">Run the simulated incident and use the request outcomes to locate the failure along the API-to-database path.</p>
    <p ref={incidentStatus} tabIndex={-1} role="status">{baseline ? '' : status}</p>
    {!incident && <div className="runner-actions">
      <button type="button" className="primary-button" disabled={!run || active} onClick={startIncident}>
        {run && run.status !== 'idle' && !active ? 'Retry incident' : 'Run incident'}
      </button>
      {active && <button type="button" disabled={run?.status === 'cancelling'} onClick={() => cancel(incidentStatus.current)}>Cancel run</button>}
    </div>}
    {!baseline && run?.error && <p role="alert" className="run-error">{run.error.message}</p>}
    {incident && <>
      <section aria-labelledby="investigation-symptoms">
        <h3 id="investigation-symptoms">Inspect request activity</h3>
        <p>Find the interval where completions disappear. What happens to offered traffic, rejections, and failures in that interval?</p>
        <TrafficChart result={incident} preferredView="bars" />
        {!evidenceOpen && <div className="runner-actions">
          <button type="button" onClick={() => setEvidenceOpen(true)}>Reveal service evidence</button>
        </div>}
      </section>
      {evidenceOpen && <section aria-labelledby="investigation-evidence">
        <h3 id="investigation-evidence" ref={evidenceHeading} tabIndex={-1}>Follow the request path</h3>
        <ul>
          <li><strong>API stage.</strong> {count(incident.api.accepted)} accepted, {count(incident.api.rejected)} rejected, and {count(incident.api.peakWaiting)} peak waiting.</li>
          <li><strong>Database stage.</strong> Failure observed at {ms(incident.database.outage?.failedAtMs)} and recovery observed at {ms(incident.database.outage?.recoveredAtMs)}. {count(incident.database.rejectedUnavailable)} handoffs rejected while unavailable. Work lost at failure: {count(incident.database.failedActive)} active and {count(incident.database.failedQueued)} queued.</li>
        </ul>
        <fieldset className="investigation-choices">
          <legend>Which explanation fits the evidence?</legend>
          {hypotheses.map(({ label }, index) => <label key={label}>
            <input type="radio" name="investigation-hypothesis" checked={hypothesis === index} onChange={() => setHypothesis(index)} /> {label}
          </label>)}
        </fieldset>
        <p role="status">{hypothesis !== null && hypotheses[hypothesis]?.feedback}</p>
        {hypothesis !== null && <p>API acceptance means the request entered or started at that stage. The API slot is released at database handoff. Callers see the end-to-end outcome, which includes what happened at the database.</p>}
      </section>}
      {hypothesis !== null && <section aria-labelledby="investigation-experiment">
        <h3 id="investigation-experiment">Test earlier database recovery</h3>
        <p>Move database recovery from {ms(incidentRecoveryAtMs)} to {ms(earlierRecoveryAtMs)}. The failure time, traffic, and service settings stay fixed.</p>
        <fieldset className="investigation-choices">
          <legend>Which losses do you predict will decrease?</legend>
          {['Rejections during downtime', 'Work lost at the moment of failure', 'Both', 'Neither'].map((choice) => <label key={choice}>
            <input type="radio" name="investigation-prediction" checked={prediction === choice} onChange={() => setPrediction(choice)} /> {choice}
          </label>)}
        </fieldset>
        <p ref={replayStatus} tabIndex={-1} role="status">{baseline ? status : ''}</p>
        <div className="runner-actions">
          <button type="button" className="primary-button" disabled={active || !prediction} onClick={startReplay}>
            {baseline ? 'Run earlier recovery again' : 'Recover the database earlier'}
          </button>
          {active && <button type="button" disabled={run?.status === 'cancelling'} onClick={() => cancel(replayStatus.current)}>Cancel run</button>}
        </div>
        {baseline && run?.error && <p role="alert" className="run-error">{run.error.message}</p>}
      </section>}
      {replay && <Comparison incident={incident} replay={replay} />}
    </>}
  </section>;
}

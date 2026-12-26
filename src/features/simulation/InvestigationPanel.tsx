import { useEffect, useRef, useState, type ComponentType } from 'react';
import type { RunState, SimulationRunController } from '../../application/simulation-run.js';
import type { ScenarioConfig } from '../../domain/config.js';
import type { RunResult } from '../../domain/types.js';
import { createBrowserSimulationController } from '../../infrastructure/worker/worker-client.js';
import { isCompleteInvestigationRun } from './investigation.js';
import { TrafficChart } from './TrafficChart.js';

export interface InvestigationLesson {
  readonly title: string;
  readonly intro: string;
  readonly activityPrompt: string;
  readonly Symptoms?: ComponentType<{ incident: RunResult }>;
  readonly scenarios: { readonly incident: ScenarioConfig; readonly replay: ScenarioConfig };
  readonly expectedOffered: number;
  readonly hypotheses: readonly { readonly label: string; readonly feedback: string }[];
  readonly Evidence: ComponentType<{ incident: RunResult }>;
  readonly experimentTitle: string;
  readonly experimentDescription: string;
  readonly predictionPrompt: string;
  readonly predictions: readonly string[];
  readonly replayLabel: string;
  readonly repeatLabel: string;
  readonly Comparison: ComponentType<{ incident: RunResult; replay: RunResult }>;
}

export function InvestigationPanel({ lesson, onExit, onHub, nextTitle, onNext }: {
  lesson: InvestigationLesson; onExit: () => void; onHub: () => void;
  nextTitle: string | null; onNext: () => void;
}) {
  const { scenarios, expectedOffered, hypotheses, Symptoms, Evidence, Comparison } = lesson;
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
  const incident = baseline ?? (isCompleteInvestigationRun(result, scenarios.incident, expectedOffered) ? result : null);
  const replay = baseline && isCompleteInvestigationRun(result, scenarios.replay, expectedOffered) ? result : null;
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
    controllerRef.current?.start(scenarios.incident);
  };
  const startReplay = () => {
    if (!incident || !prediction) return;
    replayStatus.current?.focus();
    setBaseline(incident);
    controllerRef.current?.start(scenarios.replay);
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
    <h1 id="investigation-title" ref={heading} tabIndex={-1}>{lesson.title}</h1>
    <div className="runner-actions investigation-navigation">
      <button type="button" onClick={onExit}>Return to simulator</button>
      <button type="button" onClick={onHub}>Return to investigations</button>
      {incident && <button type="button" onClick={restart}>Restart investigation</button>}
    </div>
    <p className="panel-intro">{lesson.intro}</p>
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
        {Symptoms && <Symptoms incident={incident} />}
        <p>{lesson.activityPrompt}</p>
        <TrafficChart result={incident} preferredView="bars" />
        {!evidenceOpen && <div className="runner-actions">
          <button type="button" onClick={() => setEvidenceOpen(true)}>Reveal service evidence</button>
        </div>}
      </section>
      {evidenceOpen && <section aria-labelledby="investigation-evidence">
        <h3 id="investigation-evidence" ref={evidenceHeading} tabIndex={-1}>Follow the request path</h3>
        <Evidence incident={incident} />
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
        <h3 id="investigation-experiment">{lesson.experimentTitle}</h3>
        <p>{lesson.experimentDescription}</p>
        <fieldset className="investigation-choices">
          <legend>{lesson.predictionPrompt}</legend>
          {lesson.predictions.map((choice) => <label key={choice}>
            <input type="radio" name="investigation-prediction" checked={prediction === choice} onChange={() => setPrediction(choice)} /> {choice}
          </label>)}
        </fieldset>
        <p ref={replayStatus} tabIndex={-1} role="status">{baseline ? status : ''}</p>
        <div className="runner-actions">
          <button type="button" className="primary-button" disabled={active || !prediction} onClick={startReplay}>
            {baseline ? lesson.repeatLabel : lesson.replayLabel}
          </button>
          {active && <button type="button" disabled={run?.status === 'cancelling'} onClick={() => cancel(replayStatus.current)}>Cancel run</button>}
        </div>
        {baseline && run?.error && <p role="alert" className="run-error">{run.error.message}</p>}
      </section>}
      {replay && <>
        <Comparison incident={incident} replay={replay} />
        <div className="runner-actions"><button type="button" onClick={onNext}>{nextTitle ? `Next investigation: ${nextTitle}` : 'Explore investigations'}</button></div>
      </>}
    </>}
  </section>;
}

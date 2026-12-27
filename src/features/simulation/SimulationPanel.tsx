import { DashboardIcon } from '../../components/DashboardIcon.js';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { BROWSER_LIMITS } from '../../application/browser-scenario.js';
import { encodeScenarioFile } from '../../application/scenario-file.js';
import type { RunState, RunStatus, SimulationRunController } from '../../application/simulation-run.js';
import type { ScenarioConfig } from '../../domain/config.js';
import { downloadScenarioFile, readScenarioFile } from '../../infrastructure/browser/scenario-file.js';
import { createBrowserSimulationController } from '../../infrastructure/worker/worker-client.js';
import { fieldLabels, parseDraft, presetDraft, type ArrivalKind, type Draft, type DurationKind, type FormError, type NumericField, type Preset } from './form.js';
import { InvestigationPanel } from './InvestigationPanel.js';
import { InvestigationHub } from './InvestigationHub.js';
import { investigations, type InvestigationId } from './investigationCatalog.js';
import { SimulationResults } from './SimulationResults.js';
import { SandboxComparison } from './SandboxComparison.js';
import type { ExperimentRun } from './experimentComparison.js';
import type { ChartView } from './TrafficChart.js';

const statusLabels: Record<RunStatus, string> = {
  idle: 'Idle', starting: 'Starting', running: 'Running', cancelling: 'Cancelling', complete: 'Completed',
  truncated: 'Truncated', cancelled: 'Cancelled', error: 'Failed',
};
const activeStatuses: readonly RunStatus[] = ['starting', 'running', 'cancelling'];

function NumericInput({ field, draft, errors, onChange, hint, decimal = false }: {
  field: NumericField; draft: Draft; errors: readonly FormError[]; onChange: (field: NumericField, value: string) => void; hint?: string; decimal?: boolean;
}) {
  const error = errors.find((item) => item.field === field);
  const id = `simulation-${field}`;
  return <div className="form-field"><label htmlFor={id}>{fieldLabels[field]}</label>
    <input id={id} type="text" inputMode={decimal ? 'decimal' : 'numeric'} value={draft[field]} onChange={(event) => onChange(field, event.target.value)} aria-invalid={error ? true : undefined} aria-describedby={[hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined} />
    {hint && <span className="field-hint" id={`${id}-hint`}>{hint}</span>}
    {error && <span className="field-error" id={`${id}-error`}>{error.message}</span>}
  </div>;
}

function ServiceFields({ service, draft, errors, onChange, onKindChange, onOutageChange }: {
  service: 'api' | 'database'; draft: Draft; errors: readonly FormError[];
  onChange: (field: NumericField, value: string) => void; onKindChange: (service: 'api' | 'database', value: DurationKind) => void;
  onOutageChange: (service: 'api' | 'database', enabled: boolean) => void;
}) {
  const api = service === 'api';
  const kind = api ? draft.apiDurationKind : draft.databaseDurationKind;
  const outageEnabled = api ? draft.apiOutageEnabled : draft.databaseOutageEnabled;
  const field = (name: 'capacity' | 'queue' | 'duration' | 'min' | 'max'): NumericField => {
    const lookup = api
      ? { capacity: 'apiCapacity', queue: 'apiQueueCapacity', duration: 'apiDurationMs', min: 'apiMinMs', max: 'apiMaxMs' } as const
      : { capacity: 'databaseCapacity', queue: 'databaseQueueCapacity', duration: 'databaseDurationMs', min: 'databaseMinMs', max: 'databaseMaxMs' } as const;
    return lookup[name];
  };
  return <fieldset className="form-group"><legend>{api ? 'API server' : 'Database'}</legend>
    <div className="form-grid">
      <NumericInput field={field('capacity')} draft={draft} errors={errors} onChange={onChange} hint="Parallel service slots" />
      <NumericInput field={field('queue')} draft={draft} errors={errors} onChange={onChange} hint="Waiting places, excluding slots" />
      <div className="form-field"><label htmlFor={`${service}-duration-kind`}>Service duration</label>
        <select id={`${service}-duration-kind`} aria-describedby={`${service}-duration-hint`} value={kind} onChange={(event) => onKindChange(service, event.target.value === 'fixed' ? 'fixed' : 'discrete_uniform')}>
          <option value="fixed">Fixed</option><option value="discrete_uniform">Discrete uniform</option>
        </select><span className="field-hint" id={`${service}-duration-hint`}>Sampled when service starts</span></div>
      {kind === 'fixed'
        ? <NumericInput field={field('duration')} draft={draft} errors={errors} onChange={onChange} hint="Milliseconds" />
        : <><NumericInput field={field('min')} draft={draft} errors={errors} onChange={onChange} hint="Milliseconds, inclusive" /><NumericInput field={field('max')} draft={draft} errors={errors} onChange={onChange} hint="Milliseconds, inclusive" /></>}
    </div>
    <div className="outage-controls">
      <label className="outage-toggle"><input type="checkbox" checked={outageEnabled} onChange={(event) => onOutageChange(service, event.target.checked)} />Schedule {api ? 'API' : 'database'} outage</label>
      {outageEnabled && <>
        <p className="outage-policy">Failure loses active and queued work. New admissions are rejected until recovery. Times are absolute logical milliseconds; recovery must be within the horizon plus drain limit.</p>
        <div className="form-grid">
          <NumericInput field={api ? 'apiFailureAtMs' : 'databaseFailureAtMs'} draft={draft} errors={errors} onChange={onChange} hint="Milliseconds, inclusive" />
          <NumericInput field={api ? 'apiRecoveryAtMs' : 'databaseRecoveryAtMs'} draft={draft} errors={errors} onChange={onChange} hint="Milliseconds, exclusive outage end" />
        </div>
      </>}
    </div>
  </fieldset>;
}

export function SimulationPanel() {
  const [view, setView] = useState<'sandbox' | 'hub' | InvestigationId>('sandbox');
  const [hubFocus, setHubFocus] = useState<InvestigationId | null>(null);
  const [configurationOpen, setConfigurationOpen] = useState(true);
  const [guidanceOpen, setGuidanceOpen] = useState(false);
  const [preset, setPreset] = useState<Preset>('fixed');
  const [draft, setDraft] = useState<Draft>(() => presetDraft('fixed'));
  const [errors, setErrors] = useState<readonly FormError[]>([]);
  const [run, setRun] = useState<RunState | null>(null);
  const [baseline, setBaseline] = useState<ExperimentRun | null>(null);
  const [chartView, setChartView] = useState<ChartView | null>(null);
  const [importedConfig, setImportedConfig] = useState<ScenarioConfig | null>(null);
  const [readingFile, setReadingFile] = useState(false);
  const [fileStatus, setFileStatus] = useState('');
  const [fileError, setFileError] = useState('');
  const controllerRef = useRef<SimulationRunController | null>(null);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const resetButtonRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const presetRef = useRef<HTMLSelectElement>(null);
  const importRequest = useRef(0);
  const focusPreset = useRef(false);
  const hubButtonRef = useRef<HTMLButtonElement>(null);
  const hubNavRef = useRef<HTMLButtonElement>(null);
  const hubOrigin = useRef<'button' | 'nav'>('button');
  const returningToSandbox = useRef(false);

  useEffect(() => {
    const controller = createBrowserSimulationController();
    controllerRef.current = controller;
    setRun(controller.getState());
    const unsubscribe = controller.subscribe(setRun);
    return () => { importRequest.current++; controllerRef.current = null; unsubscribe(); controller.dispose(); };
  }, []);

  useEffect(() => {
    if (importedConfig === null && focusPreset.current) {
      focusPreset.current = false;
      presetRef.current?.focus();
    }
  }, [importedConfig]);

  useEffect(() => {
    if (view === 'sandbox' && returningToSandbox.current) {
      returningToSandbox.current = false;
      (hubOrigin.current === 'nav' ? hubNavRef : hubButtonRef).current?.focus();
    }
  }, [view]);

  const active = run !== null && activeStatuses.includes(run.status);
  const latest = run?.result && run.runId !== null ? { runId: run.runId, result: run.result } : null;
  const current = importedConfig === null ? parseDraft(draft) : { ok: true as const, config: importedConfig };
  const draftChanged = !!run?.result && (!current.ok || JSON.stringify(current.config) !== JSON.stringify(run.result.config));
  const fileActionsDisabled = active || run === null;
  const openHub = (origin: 'button' | 'nav') => {
    if (fileActionsDisabled || readingFile) return;
    hubOrigin.current = origin;
    setHubFocus(null);
    setView('hub');
  };
  const returnToSandbox = () => {
    returningToSandbox.current = true;
    setView('sandbox');
  };
  const selectedIndex = investigations.findIndex((item) => item.id === view);
  const selected = investigations[selectedIndex];
  const next = investigations[selectedIndex + 1];
  const editNumber = (field: NumericField, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => current.filter((error) => error.field !== field
      && !(error.field === 'arrival' && ['horizonMs', 'gapMs', 'ratePerSecond'].includes(field))
      && error.dependsOn !== field));
  };
  const changeKind = (service: 'api' | 'database', value: DurationKind) => {
    setDraft((current) => service === 'api' ? { ...current, apiDurationKind: value } : { ...current, databaseDurationKind: value });
    const durationFields = service === 'api' ? ['apiDurationMs', 'apiMinMs', 'apiMaxMs'] : ['databaseDurationMs', 'databaseMinMs', 'databaseMaxMs'];
    setErrors((current) => current.filter((error) => !durationFields.includes(error.field)));
  };
  const changeOutage = (service: 'api' | 'database', enabled: boolean) => {
    setDraft((current) => service === 'api' ? { ...current, apiOutageEnabled: enabled } : { ...current, databaseOutageEnabled: enabled });
    const fields = service === 'api' ? ['apiFailureAtMs', 'apiRecoveryAtMs'] : ['databaseFailureAtMs', 'databaseRecoveryAtMs'];
    setErrors((current) => current.filter((error) => !fields.includes(error.field)));
  };
  const choosePreset = (value: Preset) => { setPreset(value); setDraft(presetDraft(value)); setErrors([]); };
  const changeArrivalKind = (kind: ArrivalKind) => {
    const next = { ...draft, arrivalKind: kind };
    setDraft(next);
    const parsed = parseDraft(next);
    setErrors((current) => current.filter((error) => !['arrival', 'gapMs', 'ratePerSecond'].includes(error.field)
      && (error.field !== 'horizonMs' || (!parsed.ok && parsed.errors.some((item) => item.field === 'horizonMs')))));
  };
  const start = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (fileActionsDisabled || readingFile) return;
    if (!current.ok) { setErrors(current.errors); return; }
    if (importedConfig === null) setErrors([]);
    setFileStatus('');
    setFileError('');
    if (document.activeElement === startButtonRef.current || event.currentTarget.querySelector('.runner-fields')?.contains(document.activeElement)) {
      resetButtonRef.current?.focus();
    }
    controllerRef.current?.start(current.config);
  };
  const cancel = () => {
    if (document.activeElement === cancelButtonRef.current) resetButtonRef.current?.focus();
    controllerRef.current?.cancel();
  };
  const openFilePicker = () => {
    if (fileActionsDisabled) return;
    importRequest.current++;
    setReadingFile(false);
    setFileStatus('');
    setFileError('');
    fileInputRef.current?.click();
  };
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || fileActionsDisabled) return;
    const request = ++importRequest.current;
    setReadingFile(true);
    setFileStatus('Reading scenario file.');
    setFileError('');
    const decoded = await readScenarioFile(file);
    if (request !== importRequest.current) return;
    setReadingFile(false);
    if (!decoded.ok) {
      setFileStatus('');
      setFileError(decoded.message);
      return;
    }
    setImportedConfig(decoded.value);
    setFileStatus('Scenario imported. Select Start simulation to run it.');
  };
  const exportFile = () => {
    if (fileActionsDisabled || readingFile) return;
    setFileStatus('');
    setFileError('');
    if (!current.ok) { setErrors(current.errors); return; }
    const encoded = encodeScenarioFile(current.config);
    if (!encoded.ok) { setFileError(encoded.message); return; }
    try {
      downloadScenarioFile(encoded.value);
      setFileStatus('Scenario download requested.');
    } catch {
      setFileError('The scenario download could not be started.');
    }
  };
  const returnToPresets = () => {
    focusPreset.current = true;
    setImportedConfig(null);
    setFileStatus('');
    setFileError('');
  };
  const reset = () => {
    importRequest.current++;
    setReadingFile(false);
    setFileStatus('');
    setFileError('');
    setImportedConfig(null);
    controllerRef.current?.reset();
    setDraft(presetDraft(preset));
    setErrors([]);
  };

  return <>
    <section className={`workbench${configurationOpen ? '' : ' configuration-collapsed'}`} id="simulation" aria-labelledby="runner-title" hidden={view !== 'sandbox'}>
    <nav className="dashboard-nav" aria-label="Simulation navigation"><a href="#simulation" title="Configuration" onClick={() => setConfigurationOpen(true)}><span aria-hidden="true">⚙</span><span>Configure</span></a><a href="#results-area" title="Results"><span aria-hidden="true">▥</span><span>Results</span></a><button ref={hubNavRef} type="button" disabled={fileActionsDisabled || readingFile} onClick={() => openHub('nav')}><span aria-hidden="true">◇</span><span>Investigations</span></button><a href="#architecture-title"><DashboardIcon name="route" /><span>Model</span></a><a href="#concepts-title"><DashboardIcon name="notes" /><span>Notes</span></a></nav>
    <div className={`panel runner${guidanceOpen ? ' show-guidance' : ''}`}>
    <div className="runner-actions investigation-entry">
      <button ref={hubButtonRef} type="button" disabled={fileActionsDisabled || readingFile} onClick={() => openHub('button')}>Explore investigations</button>
    </div>
    <button type="button" className="configuration-toggle" aria-expanded={configurationOpen} aria-controls="configuration-content" onClick={() => setConfigurationOpen(!configurationOpen)}>{configurationOpen ? 'Hide configuration' : 'Show configuration'}</button>
    <div id="configuration-content" hidden={!configurationOpen}>
    <button className="guidance-toggle" type="button" aria-pressed={guidanceOpen} onClick={() => setGuidanceOpen(!guidanceOpen)}>{guidanceOpen ? 'Hide field guidance' : 'Show field guidance'}</button>
    <div className="panel-heading"><div><p className="section-label">02 <span>/</span> WORKBENCH</p><h2 id="runner-title">Simulation configuration</h2></div><span className="tag"><span className="tag-dot" aria-hidden="true" /> BROWSER-SIDE</span></div>
    <p className="panel-intro">Set up your workload and service capacity. Every run is simulated locally, with a reproducible seed.</p>
    <div className="request-path" aria-label="Request path: traffic generator, API server, database"><span>Traffic</span><span aria-hidden="true">→</span><span>API server</span><span aria-hidden="true">→</span><span>Database</span></div>
    <form onSubmit={start} noValidate>
      {importedConfig === null ? <fieldset className="runner-fields" disabled={fileActionsDisabled || readingFile}>
        <div className="form-grid top-fields">
          <div className="form-field"><label htmlFor="simulation-preset">Starting preset</label><select ref={presetRef} id="simulation-preset" aria-describedby="simulation-preset-hint" value={preset} onChange={(event) => { const value = event.target.value; if (value === 'fixed' || value === 'stochastic' || value === 'surge') choosePreset(value); }}><option value="fixed">Fixed workload</option><option value="stochastic">Stochastic workload</option><option value="surge">Traffic surge</option></select><span className="field-hint" id="simulation-preset-hint">Selecting a preset replaces the draft.</span></div>
          <NumericInput field="seed" draft={draft} errors={errors} onChange={editNumber} hint="Nonzero 32-bit integer" />
          <NumericInput field="horizonMs" draft={draft} errors={errors} onChange={editNumber} hint="Arrival window, milliseconds" />
        </div>
        <fieldset className="form-group" aria-describedby={errors.some((error) => error.field === 'arrival') ? 'simulation-arrival-error' : undefined}><legend>Traffic arrivals</legend><div className="form-grid">
          <div className="form-field"><label htmlFor="simulation-arrival-kind">Arrival distribution</label><select id="simulation-arrival-kind" aria-describedby="simulation-arrival-kind-hint" value={draft.arrivalKind} onChange={(event) => changeArrivalKind(event.target.value === 'fixed' ? 'fixed' : event.target.value === 'phased' ? 'phased' : 'quantized_exponential')}><option value="fixed">Fixed gap</option><option value="quantized_exponential">Quantized exponential</option><option value="phased">Traffic surge schedule</option></select><span className="field-hint" id="simulation-arrival-kind-hint">Exponential arrivals use a 1 ms grid. Surge phases use fixed gaps.</span></div>
          {draft.arrivalKind === 'phased' ? <p className="arrival-schedule-note">Fixed gaps by phase: 100 → 40 → 10 → 40 → 100 ms. Phase starts divide the horizon into fifths, rounded down, and reset the cadence. Minimum horizon: 5 ms.</p> : draft.arrivalKind === 'fixed' ? <NumericInput field="gapMs" draft={draft} errors={errors} onChange={editNumber} hint="Milliseconds between arrivals" /> : <NumericInput field="ratePerSecond" draft={draft} errors={errors} onChange={editNumber} hint="Requests/s, from 0.001 to 100" decimal />}
        </div></fieldset>
        <ServiceFields service="api" draft={draft} errors={errors} onChange={editNumber} onKindChange={changeKind} onOutageChange={changeOutage} />
        <ServiceFields service="database" draft={draft} errors={errors} onChange={editNumber} onKindChange={changeKind} onOutageChange={changeOutage} />
      </fieldset> : <section className="imported-configuration" aria-labelledby="imported-configuration-title">
        <h3 id="imported-configuration-title">Imported configuration</h3>
        <pre>{JSON.stringify(importedConfig, null, 2)}</pre>
      </section>}
      <details className="safety-limits"><summary>Browser safety limits</summary><p>Each run allows up to {BROWSER_LIMITS.maxRequests.toLocaleString('en-US')} requests, {BROWSER_LIMITS.maxProcessedEvents.toLocaleString('en-US')} processed events, {BROWSER_LIMITS.maxScheduledEvents.toLocaleString('en-US')} scheduled events, {BROWSER_LIMITS.maxPendingEvents.toLocaleString('en-US')} pending events, and {BROWSER_LIMITS.maxDrainMs.toLocaleString('en-US')} ms of simulated drain. Hitting a limit can produce a partial result.</p></details>
      {importedConfig === null && errors.length > 0 && <div className="form-errors" role="alert"><strong>Check your configuration</strong><ul>{errors.map((error, index) => <li id={error.field === 'arrival' && errors.findIndex((item) => item.field === 'arrival') === index ? 'simulation-arrival-error' : undefined} key={`${error.field}-${index}`}>{error.field === 'arrival' ? 'Traffic' : fieldLabels[error.field]}: {error.message}</li>)}</ul></div>}
      <div className="runner-actions">
        <button type="button" onClick={openFilePicker} disabled={fileActionsDisabled}>Import Scenario</button>
        <input ref={fileInputRef} type="file" accept=".json,application/json" aria-label="Scenario file" hidden onChange={importFile} />
        <button type="button" onClick={exportFile} disabled={fileActionsDisabled || readingFile}>Export Scenario</button>
        {importedConfig !== null && <button type="button" onClick={returnToPresets} disabled={fileActionsDisabled || readingFile}>Return to presets</button>}
      </div>
      <p className="scenario-file-feedback" aria-live="polite" aria-atomic="true">{fileStatus}</p>
      {fileError && <p className="scenario-file-feedback run-error" role="alert">{fileError}</p>}
      <div className="runner-actions">
        <button ref={startButtonRef} className="primary-button" type="submit" disabled={fileActionsDisabled || readingFile}>Start simulation</button>
        <button ref={cancelButtonRef} type="button" onClick={cancel} disabled={!active || run?.status === 'cancelling'}>Cancel</button>
        <button ref={resetButtonRef} type="button" onClick={reset} disabled={run === null}>Reset</button>
      </div>
    </form>
    <div className="run-status"><p role="status" aria-label="Simulation run status" aria-live="polite" aria-atomic="true"><span className={`run-dot ${run?.status ?? 'idle'}`} aria-hidden="true" />{run === null ? 'Preparing runner' : statusLabels[run.status]}</p>
      {active && run && <p className="run-progress" aria-live="off">Processed {run.processedEvents.toLocaleString('en-US')} events · Logical time {run.nowMs.toLocaleString('en-US')} ms</p>}
      {run?.error && <p className="run-error" role="alert">{run.error.message}</p>}
    </div>
    <p className="runner-note">Same configuration and seed reproduce results within the same engine build and JavaScript environment. Fixed inputs do not use random draws. Stochastic replay may differ between runtimes.</p>
    </div></div>
    <div className="workbench-results" id="results-area" tabIndex={-1}>{!run?.result && <header className="simulation-heading"><div><h1>Simulation Analytics</h1><p>Event-derived results from your browser-side simulation.</p></div></header>}
      <SandboxComparison baseline={baseline} latest={latest} active={active} failed={run?.status === 'error'} onBaselineChange={setBaseline} />
      {run?.result ? <SimulationResults result={run.result} draftChanged={draftChanged} preferredView={chartView} onViewChange={setChartView} /> : <section className="results-empty panel" aria-labelledby="empty-results-title"><p className="section-label">SIMULATED RESULTS</p><h2 id="empty-results-title">Your analysis starts here</h2><p>{active ? 'Simulation in progress. Results will appear when the run ends.' : run?.error ? 'The run could not produce results. Check the message and try again.' : 'Configure your workload and run the simulation to explore request activity and service pressure.'}</p><div className="empty-path" aria-hidden="true">◌ <span>→</span> ◇ <span>→</span> ◌</div><p>Results describe the simulated model, not real infrastructure.</p></section>}
    </div>
    </section>
    {view === 'hub' && <InvestigationHub focusLesson={hubFocus} onStart={setView} onReturn={returnToSandbox} />}
    {selected && <InvestigationPanel key={selected.id} lesson={selected.lesson} onExit={returnToSandbox}
      onHub={() => { setHubFocus(selected.id); setView('hub'); }}
      nextTitle={next?.title ?? null} onNext={() => { setHubFocus(next?.id ?? null); setView('hub'); }} />}
  </>;
}

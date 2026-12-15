import type { ReactNode } from 'react';
import type { RunResult } from '../../domain/types.js';

export const count = (value: number) => value.toLocaleString('en-US');
export const ms = (value: number | null | undefined) => value == null ? 'Unavailable' : `${count(value)} ms`;
export const share = (result: RunResult) => (100 * result.completed / result.offered).toFixed(2);

export function InvestigationComparison({ incident, caption, replayLabel, rows, children }: {
  incident: RunResult;
  caption: string;
  replayLabel: string;
  rows: readonly (readonly string[])[];
  children: ReactNode;
}) {
  return <section aria-labelledby="investigation-comparison">
    <h3 id="investigation-comparison">What changed?</h3>
    <table className="investigation-table">
      <caption>{caption}</caption>
      <thead><tr><th scope="col">Metric</th><th scope="col">Incident</th><th scope="col">{replayLabel}</th></tr></thead>
      <tbody>{rows.map(([label, before, after]) => <tr key={label}><th scope="row">{label}</th><td>{before}</td><td>{after}</td></tr>)}</tbody>
    </table>
    <p className="result-caption">Engine {incident.engineVersion} · Model {incident.config.modelVersion} · Seed {incident.config.seed} · Arrival window [0, {count(incident.observedUntilMs)}) ms</p>
    {children}
  </section>;
}

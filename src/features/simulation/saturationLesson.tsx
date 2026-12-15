import type { RunResult } from '../../domain/types.js';
import type { InvestigationLesson } from './InvestigationPanel.js';
import { count, ms, share, InvestigationComparison } from './InvestigationComparison.js';
import { saturationComparisonWindow, saturationOffered, saturationScenarios, saturationWindowCounts } from './investigation.js';

const percent = (value: number | null) => value === null ? 'Unavailable' : `${(value * 100).toFixed(2)}%`;
const number = (value: number | null) => value === null ? 'Unavailable' : count(value);
const interval = ({ startMs, endMs }: { startMs: number; endMs: number }) => `[${count(startMs)}, ${count(endMs)}) ms`;

function Evidence({ incident }: { incident: RunResult }) {
  const { api, database, config } = incident;
  return <>
    <ul>
      <li><strong>API stage.</strong> {count(api.accepted)} accepted, {count(api.rejected)} rejected, peak queue of {count(api.peakWaiting)}, and {percent(api.utilization)} utilization.</li>
      <li><strong>Database stage.</strong> {count(config.database.capacity)} processing slot. The queue peaked at {count(database.peakWaiting)} of {count(config.database.queueCapacity)} waiting places and averaged {number(database.meanQueueLength)} waiting requests. Utilization was {percent(database.utilization)}.</li>
      <li><strong>Database rejections.</strong> {count(database.rejected - database.rejectedUnavailable)} because the queue was full and {count(database.rejectedUnavailable)} because the database was unavailable. {count(incident.failed)} requests failed after acceptance.</li>
    </ul>
    <p>Utilization and mean queue length summarize the full arrival window, including the quieter periods. Peak waiting shows how close the queue came to its limit. Both services were up throughout.</p>
  </>;
}

function Comparison({ incident, replay }: { incident: RunResult; replay: RunResult }) {
  const results = [incident, replay];
  const firstRejections = results.map((result) => result.traffic.buckets.find((bucket) => bucket.rejected > 0));
  const rows = [
    ['Offered', ...results.map((result) => count(result.offered))],
    ['Completed', ...results.map((result) => count(result.completed))],
    ['Completed share', ...results.map((result) => `${share(result)}%`)],
    ['Rejected', ...results.map((result) => count(result.rejected))],
    ['Database peak waiting', ...results.map((result) => count(result.database.peakWaiting))],
    ['Database mean queue length', ...results.map((result) => number(result.database.meanQueueLength))],
    ['Database utilization', ...results.map((result) => percent(result.database.utilization))],
    ['Mean database wait for requests that started', ...results.map((result) => ms(result.database.waitMs.mean))],
    ['Mean end-to-end latency for completed requests', ...results.map((result) => ms(result.latencyMs.mean))],
    ['Maximum end-to-end latency for completed requests', ...results.map((result) => ms(result.latencyMs.max))],
    ['First bucket with rejections', ...firstRejections.map((bucket) => bucket ? interval(bucket) : 'None')],
  ];
  const before = saturationWindowCounts(incident);
  const after = saturationWindowCounts(replay);
  return <InvestigationComparison incident={incident} caption="Request outcomes through drain and database pressure in the arrival window" replayLabel="Larger queue" rows={rows}>
    <p><strong>{count(replay.completed - incident.completed)} more requests completed.</strong> The larger queue delayed the first rejections and held more work for the database to process.</p>
    {before && after && <p>During {interval(saturationComparisonWindow)}, the incident recorded {count(before.offered)} offered, {count(before.completed)} completed, and {count(before.rejected)} rejected. The replay recorded {count(after.offered)} offered, {count(after.completed)} completed, and {count(after.rejected)} rejected. These are event counts within that interval.</p>}
    <p>The database still has one slot with a 32 ms service time, so it can process up to 31.25 requests per second while the burst offers 62.5. The larger queue kept that slot busy for more of the arrival window and increased waiting. Each mean latency describes the requests that completed in that run.</p>
  </InvestigationComparison>;
}

export const saturationLesson = {
  title: 'Why are requests failing when every service is up?',
  intro: 'Run the incident and investigate what happens to requests during a burst of traffic.',
  activityPrompt: 'Compare the intervals before, during, and after the burst. Where does offered traffic start to outpace completions, and when do rejections appear?',
  scenarios: saturationScenarios,
  expectedOffered: saturationOffered,
  hypotheses: [
    { label: 'The API ran out of capacity', feedback: 'The API accepted every request and had no queue. Follow the requests to the database.' },
    { label: 'The database became unavailable', feedback: 'The database kept completing requests during the burst and recorded zero unavailable admissions.' },
    { label: 'The database queue filled', feedback: 'The database was processing requests while all waiting places were occupied. New handoffs were rejected when the queue was full.' },
  ],
  Evidence,
  experimentTitle: 'Test a larger database queue',
  experimentDescription: `Increase the database queue from ${saturationScenarios.incident.database.queueCapacity} to ${saturationScenarios.replay.database.queueCapacity} waiting places. Traffic and processing capacity stay fixed.`,
  predictionPrompt: 'What do you predict a larger queue will do?',
  predictions: ['Reduce rejections and increase completed-request latency', 'Increase database processing capacity', 'Reduce rejections and decrease completed-request latency', 'Leave rejections and latency as they were'],
  replayLabel: 'Increase the database queue',
  repeatLabel: 'Run the larger queue again',
  Comparison,
} satisfies InvestigationLesson;

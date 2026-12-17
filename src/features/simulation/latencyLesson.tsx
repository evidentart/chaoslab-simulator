import type { RunResult } from '../../domain/types.js';
import type { InvestigationLesson } from './InvestigationPanel.js';
import { count, ms, InvestigationComparison } from './InvestigationComparison.js';
import { latencyOffered, latencyScenarios } from './investigation.js';

const utilization = (value: number | null) => value === null ? 'Unavailable' : `${count(value * 100)}%`;

function Symptoms({ incident }: { incident: RunResult }) {
  return <p><strong>{count(incident.completed)} of {count(incident.offered)} requests completed.</strong> Mean latency was {ms(incident.latencyMs.mean)} and maximum latency was {ms(incident.latencyMs.max)} among completed requests.</p>;
}

function Evidence({ incident }: { incident: RunResult }) {
  return <>
    <table className="investigation-table">
      <caption>Where requests spent time</caption>
      <thead><tr><th scope="col">Metric</th><th scope="col">API</th><th scope="col">Database</th></tr></thead>
      <tbody>
        <tr><th scope="row">Processing slots</th><td>{incident.config.api.capacity}</td><td>{incident.config.database.capacity}</td></tr>
        <tr><th scope="row">Fixed service time</th><td>48 ms</td><td>16 ms</td></tr>
        <tr><th scope="row">Mean queue wait for requests that started</th><td>{ms(incident.api.waitMs.mean)}</td><td>{ms(incident.database.waitMs.mean)}</td></tr>
        <tr><th scope="row">Peak waiting / queue capacity</th><td>{incident.api.peakWaiting} / {incident.config.api.queueCapacity}</td><td>{incident.database.peakWaiting} / {incident.config.database.queueCapacity}</td></tr>
        <tr><th scope="row">Arrival-window utilization</th><td>{utilization(incident.api.utilization)}</td><td>{utilization(incident.database.utilization)}</td></tr>
      </tbody>
    </table>
    <p>Utilization averages busy slot time across the full arrival window, including quieter periods. During the burst, 31.25 requests per second arrive and one API slot can process about 20.83 per second. Requests wait when arrivals outpace processing.</p>
  </>;
}

function Comparison({ incident, replay }: { incident: RunResult; replay: RunResult }) {
  const results = [incident, replay];
  const rows = [
    ['Offered', ...results.map((result) => count(result.offered))],
    ['Completed', ...results.map((result) => count(result.completed))],
    ['Rejected / failed / unfinished', ...results.map((result) => `${result.rejected} / ${result.failed} / ${result.unfinished}`)],
    ['Mean end-to-end latency', ...results.map((result) => ms(result.latencyMs.mean))],
    ['Maximum end-to-end latency', ...results.map((result) => ms(result.latencyMs.max))],
    ['Mean API queue wait', ...results.map((result) => ms(result.api.waitMs.mean))],
    ['Mean database queue wait', ...results.map((result) => ms(result.database.waitMs.mean))],
    ['Peak API waiting', ...results.map((result) => count(result.api.peakWaiting))],
    ['API utilization', ...results.map((result) => utilization(result.api.utilization))],
    ['API busy-slot time', ...results.map((result) => result.api.busySlotMs === null ? 'Unavailable' : `${count(result.api.busySlotMs)} slot-ms`)],
    ['Completion throughput', ...results.map((result) => result.windowThroughputPerSecond === null ? 'Unavailable' : `${result.windowThroughputPerSecond.toFixed(5)} requests/s`)],
  ];
  return <InvestigationComparison incident={incident} caption="Request outcomes, latency and API capacity" replayLabel="Two API slots" rows={rows}>
    <p>Both runs completed the same requests. Each request still spent 48 ms in API service and 16 ms in database service. The extra API slot removed the queue wait and provided spare capacity during quieter periods.</p>
    <p>API utilization fell because the same busy time was divided across twice the configured slot time. Throughput uses completions in the arrival window. Latency covers completed requests, and queue wait covers requests that started service, including those that started immediately.</p>
  </InvestigationComparison>;
}

export const latencyLesson = {
  title: 'Why are requests slow when none are failing?',
  intro: 'Run the incident and investigate why successful requests take longer to finish.',
  activityPrompt: 'Find the burst in offered traffic and compare it with the completion pace. The chart counts arrivals and outcomes by event time. Use the latency summary above to measure how long completed requests took.',
  Symptoms,
  scenarios: latencyScenarios,
  expectedOffered: latencyOffered,
  hypotheses: [
    { label: 'Requests waited for an API slot', feedback: 'The API accumulated a queue while database requests started immediately. API waiting accounts for the extra latency.' },
    { label: 'Requests waited for a database slot', feedback: 'Mean database queue wait was zero. Compare it with the API queue wait.' },
    { label: 'Service time explains the delay', feedback: 'The two fixed service times add up to 64 ms. Queue wait accounts for the rest.' },
  ],
  Evidence,
  experimentTitle: 'Test an extra API slot',
  experimentDescription: 'Increase API processing slots from one to two. Traffic, service times, and queue capacity stay fixed.',
  predictionPrompt: 'What will adding an API slot change?',
  predictions: ['Shorter waits with the same number of completions', 'More completions with the same waits', 'Longer waits with the same number of completions'],
  replayLabel: 'Add an API slot',
  repeatLabel: 'Run with two API slots again',
  Comparison,
} satisfies InvestigationLesson;

import type { RunResult } from '../../domain/types.js';
import type { InvestigationLesson } from './InvestigationPanel.js';
import { count, ms, share, InvestigationComparison } from './InvestigationComparison.js';
import { earlierRecoveryAtMs, incidentRecoveryAtMs, investigationScenarios, outageOffered } from './investigation.js';

const hypotheses = [
  { label: 'A traffic surge', feedback: 'Offered traffic stayed steady through the drop in completions. Check which service stopped admitting requests.' },
  { label: 'The API ran out of capacity', feedback: 'Every offered request was accepted at the API stage, and none waited for an API slot. Check what happened at the database handoff.' },
  { label: 'The database became unavailable', feedback: 'The database lost work already in progress at failure. Subsequent API handoffs were rejected while the database was down.' },
];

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
  return <InvestigationComparison incident={incident} caption="Request outcomes through drain and database downtime during the arrival window" replayLabel="Earlier recovery" rows={rows}>
    <p><strong>{count(completedDelta)} more requests completed</strong>, an increase of {shareDelta} percentage points. Earlier recovery reduced the time during which new handoffs were rejected. The work lost when the database failed stayed lost.</p>
    <p>Mean latency for completed requests was {ms(incident.latencyMs.mean)} in the incident and {ms(replay.latencyMs.mean)} after earlier recovery. That average only describes successful requests. The simulation measures the benefit of shorter downtime. Recovery cost, durability, and failover safety are outside this model.</p>
  </InvestigationComparison>;
}

export const outageLesson = {
  title: 'Why did successful API requests drop?',
  intro: 'Run the simulated incident and use the request outcomes to locate the failure along the API-to-database path.',
  activityPrompt: 'Find the interval where completions disappear. What happens to offered traffic, rejections, and failures in that interval?',
  scenarios: investigationScenarios,
  expectedOffered: outageOffered,
  hypotheses,
  Evidence: ({ incident }: { incident: RunResult }) => (
        <ul>
          <li><strong>API stage.</strong> {count(incident.api.accepted)} accepted, {count(incident.api.rejected)} rejected, and {count(incident.api.peakWaiting)} peak waiting.</li>
          <li><strong>Database stage.</strong> Failure observed at {ms(incident.database.outage?.failedAtMs)} and recovery observed at {ms(incident.database.outage?.recoveredAtMs)}. {count(incident.database.rejectedUnavailable)} handoffs rejected while unavailable. Work lost at failure: {count(incident.database.failedActive)} active and {count(incident.database.failedQueued)} queued.</li>
        </ul>
  ),
  experimentTitle: 'Test earlier database recovery',
  experimentDescription: 'Move database recovery from ' + ms(incidentRecoveryAtMs) + ' to ' + ms(earlierRecoveryAtMs) + '. The failure time, traffic, and service settings stay fixed.',
  predictionPrompt: 'Which losses do you predict will decrease?',
  predictions: ['Rejections during downtime', 'Work lost at the moment of failure', 'Both', 'Neither'],
  replayLabel: 'Recover the database earlier',
  repeatLabel: 'Run earlier recovery again',
  Comparison,
} satisfies InvestigationLesson;

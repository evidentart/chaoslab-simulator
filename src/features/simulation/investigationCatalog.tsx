import { outageLesson } from './outageLesson.js';
import { saturationLesson } from './saturationLesson.js';
import { latencyLesson } from './latencyLesson.js';

export const investigations = [
  { id: 'outage', title: 'Database outage', objective: 'Trace failed and rejected requests to an unavailable database, then test earlier recovery.', lesson: outageLesson },
  { id: 'saturation', title: 'Database saturation', objective: 'Diagnose a full database queue and compare the rejection and latency effects of a larger queue.', lesson: saturationLesson },
  { id: 'latency', title: 'Slow requests', objective: 'Locate API queue wait when requests succeed, then test an additional API slot.', lesson: latencyLesson },
] as const;

export type InvestigationId = typeof investigations[number]['id'];

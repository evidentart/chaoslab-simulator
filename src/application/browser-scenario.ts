import { scenarioSchema } from '../domain/config.js';

export const BROWSER_LIMITS = {
  maxDrainMs: 10_000,
  maxProcessedEvents: 30_000,
  maxScheduledEvents: 30_000,
  maxPendingEvents: 2_048,
  maxRequests: 10_000,
} as const;

export const browserScenarioSchema = scenarioSchema.superRefine((config, context) => {
  for (const key of Object.keys(BROWSER_LIMITS) as (keyof typeof BROWSER_LIMITS)[]) {
    if (config.limits[key] > BROWSER_LIMITS[key]) {
      context.addIssue({ code: 'custom', path: ['limits', key], message: 'Exceeds browser safety limit' });
    }
  }
});

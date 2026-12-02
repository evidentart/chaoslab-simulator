# Request accounting examples

These are simulated results from the engine, not measurements of real infrastructure. Reproduce and verify both examples with `npm test -- --reporter=dot tests/engine.test.ts` (use `npm.cmd` on Windows); see the two `reproduces the request-accounting example` cases in that file. They run with invariant checks enabled. The examples use engine `m3.0.0` and this complete version 1 configuration, with no outages:

```json
{
  "modelVersion": 1,
  "seed": 1,
  "arrival": { "horizonMs": 4, "gapMs": 1 },
  "api": { "capacity": 1, "queueCapacity": 1, "durationMs": 3 },
  "database": { "capacity": 1, "queueCapacity": 1, "durationMs": 2 },
  "limits": {
    "maxDrainMs": 20,
    "maxProcessedEvents": 100,
    "maxScheduledEvents": 100,
    "maxPendingEvents": 100,
    "maxRequests": 100
  }
}
```

The partial run changes only `maxProcessedEvents` from 100 to 5. Event-derived results:

| Result | Completed run | Budget-limited run |
| --- | ---: | ---: |
| Status / stop reason | complete / none | truncated / max_processed_events |
| Stop time / processed events | 11 ms / 10 | 3 ms / 5 |
| Offered | 4 | 4 |
| Completed / rejected / failed / unfinished | 3 / 1 / 0 / 0 | 0 / 1 / 0 / 3 |
| API accepted / database accepted | 3 / 3 | 3 / 1 |
| Completed latency sample count | 3 | 0 |
| Completed within arrival window | 0 | 0 |

In each run, `offered = completed + rejected + failed + unfinished`: respectively `4 = 3 + 1 + 0 + 0` and `4 = 0 + 1 + 0 + 3`. Failed is zero because these version 1 runs have no outages. Stage acceptance means the request started or joined that stage's queue; it does not mean the request completed end to end. In the partial run, three requests were accepted by the API but only one had reached the database when execution stopped.

The arrival horizon is `[0, 4)` ms: no arrivals at or after 4 ms are offered. A complete run may continue processing that cohort during drain, here stopping at 11 ms; all three completions occur outside the arrival window. The budget-limited run stops at 3 ms, so pending events and arrivals are not processed. Its three unfinished requests remain nonterminal: they are neither failures nor completions, and receive no completed-request latency. See [simulation models](../SIMULATION_MODELS.md) for exact ordering, measurement windows, budgets, and reproducibility limits.

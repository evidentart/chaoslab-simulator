# M2 local Node benchmark

Measured on 2026-11-04 with `npm.cmd run bench:m2` in the ChaosLab repository. The command builds the existing TypeScript project and runs `dist/examples/benchmark.js`; it installs no packages. Environment: Windows x64, Node v22.21.0, Intel(R) Core(TM) i7-14700F. This is one local measurement session, not a browser performance claim.

The historical measurement record does not identify the measured commit or engine version. Rerunning the harness measures the current checkout, which may differ from the historical implementation. The measurements below have not been rerun for this documentation update and do not establish current browser performance or universal safety limits.

## Method

The harness runs one warmup and five timed repetitions per case in one Node process, sequentially. It measures only `runScenario(config)` with `performance.now()` and reports the median elapsed time and median `processedEvents / elapsedSeconds`. The same seed (`1`) and configuration are reused for all repetitions of a case, so stochastic offered counts are identical across those repetitions. All 30 measured runs and six warmups completed without truncation.

Fixed cases use version 1 with a 20 ms arrival gap, API service 2 ms, and database service 4 ms. Stochastic cases use version 2 with 50 expected arrivals/second, API duration uniform over 1–3 ms, and database duration uniform over 3–5 ms. Both use two slots and 100 waiting places per stage. Horizons are 20,000, 200,000, and 1,000,000 ms for expected cohorts of 1,000, 10,000, and 50,000. Limits are `maxDrainMs=1,000`, `maxProcessedEvents=maxScheduledEvents=300,000`, and `maxPendingEvents=maxRequests=100,000`. The exact configurations and raw per-run timing/memory fields are emitted by the harness.

## Measured results

The table rounds displayed medians; event and offered counts are exact.

| Input | Expected offered | Actual offered | Processed events | Median elapsed | Median events/second |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fixed | 1,000 | 1,000 | 3,000 | 1.72 ms | 1.744 million |
| Stochastic | 1,000 | 1,010 | 3,030 | 1.23 ms | 2.463 million |
| Fixed | 10,000 | 10,000 | 30,000 | 5.21 ms | 5.758 million |
| Stochastic | 10,000 | 9,941 | 29,823 | 6.15 ms | 4.853 million |
| Fixed | 50,000 | 50,000 | 150,000 | 24.38 ms | 6.152 million |
| Stochastic | 50,000 | 49,974 | 149,922 | 29.97 ms | 5.002 million |

The harness also samples process `heapUsed` before and after each timed run and RSS afterward. At 50,000 expected requests, post-run RSS was roughly 80 MB in both cases. Those readings include the Node runtime, earlier runs, JIT state, and garbage collection; they are **not peak memory** or per-run engine allocation. The smallest cases show substantial warmup and timing variation, so their rates are less stable. Repeated runs on this machine or a browser may differ in wall-clock time while producing the same simulated outcomes under the stated replay conditions.

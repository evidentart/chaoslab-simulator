# Technical plans and validation

The headless engine, stochastic inputs, Worker lifecycle, browser workbench, and results dashboard are implemented. The fixed route, distributions, metrics, and limitations are specified in [SIMULATION_MODELS.md](SIMULATION_MODELS.md). Independent accessibility and usability review remains incomplete; see [the accessibility review](docs/accessibility-review.md).

## Current validation evidence

Historical local validation passed 95 Node tests and 15 Chrome browser tests. Later feature validation passed typecheck, 113 Node tests, both builds, and 16 browser tests in each of Chrome and Edge. Twelve captured pre-change engine results matched existing aggregate metrics and diagnostic transitions after excluding the engine-version label and new traffic field. These are historical results, not current CI or manual accessibility verification.

Previously reported local checks passed 118 Node tests, 23 Chrome tests, 23 Edge tests, typecheck, and both builds. These are historical local results, not GitHub CI results.

The owner confirmed the following successful runs from the GitHub Actions UI. Job logs were not independently inspected for this record:

- [CI #3](https://github.com/evidentart/chaoslab-simulator/actions/runs/43658006435) — commit `03a3376fea9d7198b3d5e0df090f462cbea6faa0`, November 14, 2026.
- [CI #2](https://github.com/evidentart/chaoslab-simulator/actions/runs/43638773693) — commit `e07d7055cdfdabfd1d2991457e604681b00503f1`.
- [CI #1](https://github.com/evidentart/chaoslab-simulator/actions/runs/43139610303) — commit `e8f40f1059c7b7f8c5127fb58bea54382cd962e6`.

CI success does not establish live deployment, public release, manual accessibility conformance, or private vulnerability-reporting availability.

## Planned capabilities

- **Service failure and recovery:** Define versioned timing and equal-time ordering, treatment of active and queued requests, admission during failure, accounting, bounds, replay, and Worker/direct-engine parity before implementation. Preserve baseline compatibility and test conservation and failure boundaries.
- **Scenario import/export and optional local persistence:** Use versioned formats and bounded storage. Older exports must migrate explicitly or fail with a useful validation error; malformed files must not run.
- Retries, circuit breakers, load balancing, and message queues require separately specified semantics and tests.

## Engineering checks

- Keep dependencies and lockfiles reproducible. CI targets Node.js 22; other declared Node versions are not covered by that workflow.
- Treat changes to event order, random draws, lifecycle transitions, and metrics as model changes. Preserve replay fixtures and document version changes.
- Benchmark with recorded workloads and environments. Browser execution limits remain conservative starting values, not measured memory guarantees.

# Technical plans and validation

The headless engine, stochastic inputs, Worker lifecycle, browser workbench, and results dashboard are implemented. The fixed route, distributions, metrics, and limitations are specified in [SIMULATION_MODELS.md](SIMULATION_MODELS.md). Independent accessibility and usability review remains incomplete; see [the accessibility review](docs/accessibility-review.md).

## Current validation evidence

Pre-commit cleanup audit (2026-11-18): typecheck, 119 Node tests, both production builds, and the complete browser suites passed. Chrome 158.0.8127.36 passed 23 cases in 12.1 seconds; Edge 157.0.4341.60 passed 23 in 12.5 seconds. Both browser processes exited successfully when run outside the sandbox. The npm advisory audit reported zero vulnerabilities. CSS cleanup removed obsolete hero/dot-chart selectors and overridden declarations; computed-style comparisons covered 38 representative states, with controlled same-page checks resolving three transient primary-button differences. Cancelled and truncated result badges now have a distinct warning treatment. No simulation or Worker semantics, dependencies, or execution budgets changed.

The owner reports approving the latest dashboard in manual visual review. Native browser zoom, Narrator, and broader manual accessibility verification remain incomplete; automated layout, CSS-zoom, focus, and keyboard checks do not establish conformance.

## Earlier validation records

ChaosLab mockup adaptation (2026-11-18): configuration and analytics sit side by side on wide screens, with container-based reflow for narrower layouts and zoom. Input guidance expands by an explicit toggle; traffic inspection is a native disclosure. Typecheck, 119 Node tests, both builds, and 23 Chrome cases passed during this pass (clean browser exit in 12.0 seconds before the final icon-only adjustment). Completed-run desktop and mobile captures were reviewed. No engine semantics or execution limits were changed; native zoom and Narrator remain unverified.

Dashboard layout refinement (2026-11-18): traffic inspection now follows the primary and supporting analytical rows, sharing selection state with the chart. Local typecheck, 119 Node tests, and both production builds passed. The Chrome browser suite exited successfully with 23 passing cases in 11.5 seconds when run outside the sandbox; earlier sandboxed teardown hangs do not count as clean passes. Desktop (1920 px) and mobile (375 px) captures were inspected. Automated layout coverage includes 320, 375, 768, 1440, and 1920 px. Native zoom, Narrator, and broader manual accessibility verification remain outstanding.

The initial Request Activity redesign used all source buckets in grouped bars or step traces. Local typecheck, 119 Node tests, and both builds passed during implementation. In Chrome and Edge, all 23 browser test cases reported passing, but each run timed out during web-server teardown and reported an additional error. Those runs did not establish a clean browser exit.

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

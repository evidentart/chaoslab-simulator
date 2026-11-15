# Implementation plan

M1 and M2 are implemented. The M2.5 repository foundation and release preparation remain in progress; the browser runner is implemented through M4A. Local builds and source changes do not imply a public release or website deployment. UI libraries are added only when needed.

## M1 — Smallest executable simulation

**Status:** Implemented and verified.

**M1 dependencies:** TypeScript in strict mode, Vitest with its compatible Vite peer, and Zod for boundary validation. M1 introduced no React, Worker, chart, or browser storage dependency. The current project versions are pinned in `package.json` and `package-lock.json`.

**Build:** Implement validated config and result types, an integer-time min-heap scheduler, stable sequence IDs, a specified seeded integer PRNG with test vectors, a fixed-gap traffic generator, concrete API/database capacity and FIFO queues, the request state machine, baseline counters and window metrics, and an event-budgeted headless runner. Use a small command or test fixture to run a scenario and inspect the result; no placeholder UI.

**Acceptance criteria:**

1. Strict typecheck and Vitest model suite pass in a Node environment with no DOM, React, Worker, or browser global.
2. A hand-computed single-request fixture completes at the exact expected timestamps and latency. A saturated queue fixture rejects at the correct stage and maintains `offered = completed + rejected`.
3. Equal-time events execute in schedule-sequence order; a fixture fixes the result of an arrival tied with a completion. Within the same engine build and JavaScript environment, repeated runs with identical config, seed, model version, and budgets yield identical ordered outcomes and aggregates.
4. Fixtures verify capacity and queue bounds, legal request transitions, monotonic clock, unique IDs, and conservation. When invariant checks are enabled, the engine also checks service bounds and live-request accounting after each event.
5. `T=0`, zero offered requests, zero queue places, and drain after `T` have documented results. Metric denominators and `null` values match SIMULATION_MODELS.md.
6. A low event, request, or logical-time budget returns a labeled truncated result with accurate unfinished counts; cancellation between steps returns a labeled cancelled result. No unbounded event trace is retained.
7. Invalid, fractional, negative, overflowing, and over-cap configurations are rejected before execution. PRNG fixed-seed test vectors pin its algorithm even though the baseline uses fixed durations.

The first milestone's review artifact is the runner and its small audited fixture set. It does not claim performance or browser usability.

## M2 — Stochastic inputs and model validation

**Status:** Implemented and verified.

**Depends on:** M1 scheduler and PRNG.

Add version 2 configuration with quantized-exponential arrival gaps, discrete-uniform service durations, and three derived PRNG streams. Keep version 1 inputs and fixed choices valid. Document the grid approximation, sample order, numerical bounds, and sampling-limit partial result. The engine continues to use integer event timestamps; logarithms occur only inside stochastic sampling. M1 already uses bounded latency summaries, so M2 does not add a histogram or percentiles. Acceptance: exact same-seed replay across step sizes, changed workloads across seeds, arrival independence from service admission and capacity, explicit statistical checks across seeded repetitions, and conservation and bounds under completion, cancellation, and truncation. Local Node benchmarks are recorded in BENCHMARKS.md.

## M2.5 — Open-source foundation

**Status:** Repository guidance, templates, licensing, and CI are present. Public-release review and verification of the security reporting route remain open.

Add Apache 2.0 licensing, contribution and community guidance, issue and pull request templates, a public roadmap, and read-only pull-request CI. Preserve the headless M1/M2 model and dependency set. Acceptance: local typecheck, tests, build, and demo pass; CI installs dependencies and runs typecheck, tests, and build on pull requests and main pushes without deployment or secrets; public-release review confirms no sensitive or generated files; private vulnerability reporting is enabled and verified as a separate owner-controlled GitHub action.

## M3 — Worker and application lifecycle

**Depends on:** a stable headless result format.

**Status:** The versioned protocol, bounded Worker runtime, browser adapter, and application lifecycle are implemented. Node tests cover malformed and stale messages, progress bounds, errors, termination, and recovery. Chrome tests compare fixed and stochastic native Worker results with the direct engine in the same browser and exercise cancellation at root and subpath URLs. Local validation of the exported snapshot passed 95 Node tests and 15 Chrome Playwright tests.

Add application commands and a dedicated Worker adapter using the versioned contract in ARCHITECTURE.md. Run in chunks, yield between chunks, validate messages, ignore stale run IDs, and terminate/recover from Worker errors. Acceptance: in the same JavaScript environment, a Worker run matches a direct core run byte-for-byte in normalized results; cancellation becomes observable while a long run is active; progress messages remain bounded; malformed and stale messages cannot change the active result.

## M4 — Browser experience

**Status:** M4A baseline browser execution, configuration controls, and simulated results are implemented. Chrome Playwright checks cover the production main flow at root and subpath URLs, validation, keyboard focus, cancellation, and layout at 320, 375, 768, and 1440 px. The checks also exercise 200% CSS zoom; they are not a browser zoom or screen-reader evaluation. The owner reports successful native browser zoom checks at 100%, 200%, and 400%, but the environment, scenarios, and observations remain undocumented. Screen-reader verification and broader accessibility review remain open. See [the accessibility checklist](docs/accessibility-review.md).

**Depends on:** M3 for browser execution and lifecycle controls.

The current React/Vite page provides baseline configuration controls, a fixed-path overview, and result summaries. Tailwind, React Flow, and Recharts are not installed; add libraries only when a specific view needs them. Keep editable arbitrary topology out of scope. Acceptance: a visitor can configure, run, cancel, and understand the first scenario; metrics include units, denominators, and partial-status labels; a production build loads under `/` and a repository subpath; Playwright covers the main flow; and Node tests continue to run the engine without browser APIs.

## Results visualization foundation

Traffic over time adds an event-derived, bounded summary and responsive SVG chart with an exact table and keyboard bucket inspection. The result contract is engine version `m2.1.0`; no model policy or execution semantics change. Acceptance covers count conservation, interval boundaries, drain, partial runs, deterministic merging, safe-integer bounds, Worker validation/parity, and browser reflow. Manual screen-reader and native zoom verification remain open. This is a focused results view, not a general event trace or comparison subsystem.

Local feature validation passed typecheck, 113 Node tests, the headless and frontend/Worker builds, and all 16 browser tests in each of installed Chrome and Edge. Twelve captured pre-change engine results matched all existing aggregate metrics and diagnostic transitions after excluding the engine-version label and new traffic field. This is local evidence, not CI for the uncommitted feature or manual accessibility verification.

## M5 — Persistence, export, and failure model

**Depends on:** versioned M4 runs and an agreed failure policy.

Add versioned scenario import/export and optional bounded browser storage. Then add a separately versioned fail/recover service behavior with exact active/queued/admission semantics. Acceptance: old exports either migrate explicitly or fail with a useful validation error; malformed files do not run; failure boundary fixtures and conservation pass; no result from the baseline model changes silently. Retries, breakers, load balancers, and message queues are subsequent decisions, each requiring its own semantics and tests.

## Cross-cutting gates

- Keep package versions and the lockfile reproducible; verify peer dependency resolution, clean install, builds, and static hosting base paths when dependencies change. `package.json` declares Node.js `^22.12.0 || ^24.0.0 || >=26.0.0`; the configured CI workflow targets Node.js 22 only. Verify other declared versions before claiming their test coverage.
- Treat engine changes as model changes when they alter event order, random draws, state transitions, or metrics. Keep golden fixtures and record version changes.
- Benchmark only after the engine is correct. Establish browser-specific request/event limits from measurements, and keep conservative defaults until then.

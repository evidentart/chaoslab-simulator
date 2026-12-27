# Architecture

## Boundary and dependency rule

The React/Vite frontend provides a responsive workbench with collapsible configuration controls and a results dashboard for the fixed baseline topology. Compact KPIs lead into Request Activity beside a supporting column on wide results panes; narrower panes reflow the System Model, Service Utilization, and Request Outcomes cards below it. Additional analysis, Traffic inspection, and Detailed run metrics disclosures retain latency, queues, stage admissions, and exact source data. Traffic inspection follows the analytical cards in a native disclosure; chart and inspector share presentation state without modifying engine output. The frontend starts the engine through the Worker adapter and application controller. Headless browser checks cover native Workers at root and repository-subpath URLs; broader accessibility review remains open. The headless TypeScript build uses `dist/`; Vite builds the frontend separately into `dist-web/`.

ChaosLab is one static TypeScript application with explicit internal boundaries. The current source dependencies are:

```text
app → features
features → application, domain types, and the browser adapter
infrastructure → application contracts and simulation
application and simulation → domain
```

This is a source dependency map, not a mandate for an interface at every arrow. Domain and simulation code may use TypeScript and pure library code, but cannot import React, DOM APIs, Web Worker APIs, browser storage, or presentation state. The application coordinates a run through a small transport contract implemented by infrastructure. The current simulation panel constructs its controller through the browser adapter; moving that construction to the app composition root is a possible future refinement. Simulation never imports infrastructure. Avoid circular imports and create abstractions only at useful boundaries.

| Area | Responsibility | Excludes |
| --- | --- | --- |
| Domain | Versioned scenario config, request and component identifiers, lifecycle states, shared result types, config validation | Scheduling, UI, browser APIs |
| Simulation | Logical clock, min-heap scheduler, seeded PRNG, handlers, two service states, metric accumulation, runtime invariants, bounded execution | React, transport, storage, wall-clock timing |
| Application | Validate inputs, encode and decode scenario files, track runs, and hand off results | Queue mechanics and rendering |
| Infrastructure | Worker runtime, Worker transport, and local browser file operations | Simulation decisions |
| Presentation | React model overview, forms, controls, and result explanation | Mutating engine state or computing authoritative metrics |

The form, scenario file codec, and run boundaries share the browser scenario schema. The application controller revalidates run inputs and incoming Worker messages. The Worker runtime validates start messages before constructing the engine. Domain owns the versioned scenario schema and shared types, and simulation modules enforce runtime lifecycle, accounting, and resource invariants. The engine also validates inputs in headless Node runs. [ADR 0010](docs/adr/0010-scenario-file-format.md) specifies the file contract.

## Run data flow

1. The visitor edits a draft or imports a local file. Import checks bytes, JSON structure, versions, and the full scenario before applying it. The validated import supplies the read-only preview, explicit Start, and Export directly. The previous editable draft is available through **Return to presets**.
2. Application creates a `runId`, records the normalized config including seed and model version, and starts a run with the expected engine version. The core owns all mutable request, service, scheduler, and metric state for that run.
3. The engine processes one event at a time in `(time, sequence)` order. A handler changes request/component state, schedules follow-up events, and updates metric accumulators at the same logical time. A step returns batch information, and the engine returns aggregate results after termination.
4. The Worker runtime runs bounded chunks and derives its progress messages from processed-event counts and the engine's logical time; progress is not separate core-engine state. It posts structured-clone-safe messages. Chunk size affects responsiveness, never event order, random draws, or final results. The UI may redraw at any cadence; rendering time never advances simulation time.
5. Application accepts messages only for the active `runId`. Presentation renders the returned result with its submitted configuration. Export uses the active configuration and creates a local JSON download. File actions leave completed results available for inspection.

The panel parses text inputs without coercing blanks to zero, then validates the version 2 draft (version 3 when an outage is enabled) with the browser scenario schema before starting. It renders the configuration embedded in the returned result. React creates and subscribes to the controller in an effect, starts runs only on a user action, and unsubscribes and disposes the controller in effect cleanup, including StrictMode replays.

The investigations hub presents the database outage, saturation, and API latency lessons in an optional recommended order. The feature-level guide panel reuses the controller and traffic chart. Each lesson defines the two validated inputs, expected cohort, evidence, and comparison. The panel retains the complete incident while the intervention runs and checks both result identities before displaying a comparison. The sandbox may enter the hub once its run and file read are idle. The guide uses its own controller during that visit and disposes it on exit. Returning to the hub focuses the selected lesson, and returning to the sandbox restores focus to the hub entry control. Guide state and results live only in page memory.

Sandbox experiment comparison pins one naturally completed result by run ID and keeps only the controller's current result as the candidate. Starting or resetting the runner drops the candidate. The baseline survives reset, imports, draft edits, and guided lessons, and is released on replacement, clearing, or reload. No additional Worker, result history, or persistence is involved. The feature compares the exact validated configurations attached to results. Metric deltas require distinct, naturally completed runs with no unfinished requests, full observation, and matching engine and model versions, seed, arrival parameters and horizon, and offered counts. Service settings and execution limits may differ. Different natural drain lengths are eligible because throughput and resource means use the matched arrival window. See [simulation models](SIMULATION_MODELS.md#metrics-and-measurement-windows) for the metric populations and denominators.

Arrival equivalence follows from the exact arrival inputs and separate seeded arrival stream in the same engine build and browser runtime. Offered counts serve as a consistency check. Service starts consume their own draws, so matching seeds do not pair service samples by request when service paths change. The comparisons summarize one simulation pair and identify changes in service timing and stochastic sampling.

## Worker contract

Use one dedicated Worker for a run. Messages are discriminated unions with `protocolVersion` and `runId`:

| Direction | Type | Required payload |
| --- | --- | --- |
| Main → Worker | `start` | Validated config including seed, model version and limits; expected engine version |
| Main → Worker | `cancel` | `runId` |
| Worker → Main | `started` | Acknowledgement after validation and engine construction |
| Worker → Main | `progress` | Processed event count and logical time |
| Worker → Main | `finished` | Terminal status and validated result summary |
| Worker → Main | `error` | Stable error code and safe message |

Progress is advisory and throttled; it is not a full event log. Results contain aggregate counts, bounded numeric summaries, config and seed, status (`complete`, `truncated`, or `cancelled`), stop time, and a stop reason where applicable. Message schemas validate both sides of the boundary. Finished responses require completion, rejection, and failure fractions to equal their respective counts divided by offered, or `null` when offered is zero. Stale `runId` messages are ignored. The Worker processes chunks and yields to its event loop between chunks so `cancel` can be received; checking a flag in a single blocking loop is insufficient. Cancellation is cooperative between events and produces a clearly partial result. If a Worker fails or is terminated, application reports an error rather than treating absent output as a completed simulation.

The engine also collects a bounded `traffic` result: at most 128 aligned time buckets for offered, completed, terminally rejected, and failed requests. Adjacent intervals merge by exact addition as logical time grows. Domain types own the summary contract and bound; the simulation collector has no browser or React dependencies. Worker validation checks interval boundaries, resolution, output size, and agreement with aggregate counts. The feature layer derives at most 24 rolling observed-rate windows from whole source buckets and renders dependency-free rate, interval-bar, source-bucket heatmap, and outcome-composition views. Separate keyboard window and bucket inspection and a native source table retain the exact counts. Partial runs exclude the incomplete final source bucket from rates. No chart state, viewport geometry, or rate derivation feeds back into execution. See SIMULATION_MODELS.md and ADRs 0005–0009. Engine `m3.0.0` accepts model versions 1–3 and adds failed outcomes and bounded per-service outage observations to the result shape. Worker envelope version 1 remains unchanged and still requires matching engine versions.

The Worker revalidates `start` even when the main thread already validated it. It processes 256 events per task and sends progress at most every 100 ms; neither wall-clock timing nor message cadence affects the simulation. A run emits at most one terminal `finished` or `error` message; `progress` counts and logical time are monotonic for that run. `cancel` is idempotent and has no effect on a different or already terminal `runId`. The main thread owns lifecycle state (`idle`, `starting`, `running`, `cancelling`, terminal) and never infers completion from silence.

The browser boundary caps processed and scheduled events at 30,000 each, pending events at 2,048, requests at 10,000, and drain at 10,000 simulated ms. These unmeasured starting ceilings bound counts, not physical memory. Diagnostics are disabled. A 30-second execution watchdog and a 2-second cancellation fallback terminate an unresponsive Worker and report an error without inventing a result. Timers can be delayed when a page is suspended. Constructing the controller or subscribing starts no run; callers explicitly start one Worker per run and dispose the controller on unmount. See ADR 0004.

## Scheduled outages

Domain model version 3 adds one nullable failure/recovery interval per service,
bounded by horizon plus drain. Simulation owns availability, atomic loss of active
and queued work, unavailable admissions, and actual observed boundaries. The engine
pre-schedules at most four controls before traffic in timestamp/API-first order;
the heap comparator remains `(timestamp, insertion sequence)`. Failure cancels only
that service's pending completions using bounded heap compaction and rebuilding,
without resequencing events, advancing time, or refunding lifetime schedule counts.
Service clearing does not promote queued requests. Recovery restores empty capacity.

Results distinguish completed, rejected, failed, and unfinished requests. Stage
accepted counts retain subsequently failed work. The Worker validates conservation,
failure subtotals, traffic totals, and actual outage timestamps against submitted
configuration and partial-run boundaries. The service state integrates downtime
over the same `[0,T)` window as occupancy; utilization retains configured slot time
in its denominator. No Worker timing enters these decisions. Optional form controls
and summaries do not mutate engine state or add a new visualization framework.
See ADR 0009 and SIMULATION_MODELS.md for boundary and cancellation semantics.

## Reproducibility and isolation

Within the same engine build and JavaScript environment, the same normalized config, seed, model version, and budgets yield the same ordered outcomes and metrics across step sizes. Stochastic sampling does not promise bit-identical results across runtimes. No wall-clock time, `Math.random()`, timer, object iteration accident, UI frame, or Worker message timing may influence a model decision. Use explicit stable ordering and a specified PRNG algorithm and draw sites. A future format may include a canonical result digest; export metadata must be enough to rerun with the same engine version. Version changes may intentionally change results and must be documented.

Core, form, server-rendered presentation, and Worker-foundation tests run under Vitest's Node environment, using fake schedulers and Worker ports. Playwright tests serve the production build at root and a repository subpath in installed Chrome, exercise the native Worker and interactive controls, and compare Worker results with a test-only direct-engine bundle in the same browser. They cover selected keyboard and responsive behavior; they do not replace full accessibility review or model tests.

## Current source layout

The repository currently contains:

```text
src/
  domain/          config, schema, request states, shared result types
  simulation/      scheduler, rng, engine, service behavior, metrics
  application/     run orchestration, browser validation, and scenario file codec
  infrastructure/  Worker runtime and browser adapters for Worker and file operations
  features/        simulation form and result presentation
  components/      shared presentation icons
  app/             React entry point and styles
tests/             core fixtures and Node-based integration tests
docs/adr/          accepted design decisions
```

Keep the first engine as a small set of concrete modules. Add a component registry or plugin interface only when a second materially different component behavior proves the need. The modeled route is fixed.

## Deployment and limits

The Vite output is static, uses a relative base, and bundles the Worker as an asset. Scenario files are processed and downloaded locally, with no server or browser storage involved. Large simulations may hit CPU, memory, or tab suspension limits even with a Worker, so budgets and partial status remain visible to users.

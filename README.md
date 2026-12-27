<p align="center">
  <img src="docs/assets/chaoslab-symbol.svg" alt="ChaosLab network symbol" width="100">
</p>

<h1 align="center">ChaosLab</h1>

<p align="center"><strong>An open-source distributed-systems simulator evolving into a failure-investigation learning lab.</strong></p>

<p align="center"><a href="https://evidentart.github.io/chaoslab-simulator/"><strong>Launch ChaosLab</strong></a></p>

<p align="center">
  <a href="LICENSE"><img src="docs/assets/badge-apache.svg" alt="License: Apache-2.0"></a>
  <img src="docs/assets/badge-typescript.svg" alt="TypeScript">
  <img src="docs/assets/badge-react.svg" alt="React">
  <img src="docs/assets/badge-browser.svg" alt="Browser-side">
</p>

---

ChaosLab is a free, open-source, browser-side distributed-systems simulator for exploring how traffic, service capacity, and bounded queues affect request outcomes. It can be hosted as static files and runs locally without required accounts, a backend, paid services, or API keys. It does not access real infrastructure.

**Current status:** Run a traffic generator → API server → database model with fixed, stochastic, or phased traffic and optional scheduled service outages in the browser or from Node.js. Playwright covers the production browser flow in Chrome and Edge; broader accessibility review remains open. All results are **simulated**, not measurements of real systems.

## Features

Available today:

- A deterministic, integer-millisecond event scheduler with stable ordering for events at the same time.
- A two-stage request lifecycle with service capacity, bounded FIFO queues, completion, and rejection.
- One optional scheduled API outage and database outage. Failure loses active and queued work; admissions while down are rejected; recovery restores empty capacity. Results distinguish failed requests, unavailable admissions, observed recovery, and arrival-window downtime. Version 3 defines these semantics; versions 1 and 2 remain supported.
- Fixed traffic and service times, quantized-exponential arrivals and discrete-uniform service times using seeded random streams, and deterministic phased fixed-gap arrivals. Version 1 fixed scenarios remain supported.
- Validated configuration, execution budgets, drain limits, and labeled partial results for truncation or cancellation.
- Event-derived request, latency, throughput, utilization, and queue-length summaries, with Node-based model tests and runnable examples.
- A responsive browser workbench with Fixed workload, Stochastic workload, and Traffic surge presets, editable configuration, cancellation, and simulated results. Traffic surge varies arrivals across five phases (10 → 25 → 100 → 25 → 10 requests/s nominally) against a bounded database queue, producing real overload and recovery.
- Local import and export of versioned JSON scenario files, including the seed, model version, phase schedule, outages, and execution limits.
- A results dashboard with compact KPIs, Request Activity, and supporting System Model, Service Utilization, and Request Outcomes cards. All workloads default to Rate trend and also offer Activity heatmap, Interval counts, and Pie chart; explicit chart selection persists across runs in the page session. Heatmap intensity is relative to each series, and rates use exact counts over whole source buckets. Connections are visual guides. At most 24 rate windows are plotted; all 128 or fewer source buckets remain available through keyboard inspection and the exact table. Drain events are included; partial runs exclude their incomplete final source bucket from rates.

Select **Explore investigations** in the workbench to open the guided learning path. Choose a database outage, database queue saturation, or API latency investigation. The recommended order is optional. Each guide runs locally and keeps its comparison in page memory. The learner pilot remains on the [roadmap](ROADMAP.md).

Enable **Schedule API outage** or **Schedule database outage** within a service's controls to set absolute integer failure/recovery times. Require `0 <= failure < recovery <= horizon + drain`. A failure wins a tied completion; recovery precedes tied admission. All scheduled boundaries run before natural completion. Reset or choosing a preset disables outages. The outcome pie and exact activity views include a separate Failed category when an outage is configured. These are simulated volatile-work failures, not durable database crash recovery.

## Getting started

The Node.js range declared in `package.json` is `^22.12.0 || ^24.0.0 || >=26.0.0`. The configured CI workflow targets Node.js 22; it does not cover the other declared versions. Use a compatible Node.js installation and npm. From the repository root:

```sh
npm ci
npm run demo
```

The demo builds the TypeScript project and prints JSON results for fixed, stochastic, and scheduled-outage scenarios from [examples/run.ts](examples/run.ts). It simulates the model locally and does not contact infrastructure.

To view the browser runner locally:

```sh
npm run dev
```

Open the local address printed by Vite, choose a preset, and select **Start simulation**. Enter integer fields using whole-number digits. **Show field guidance** reveals input hints; configuration can be collapsed and reopened. Use **Chart type** to choose Rate trend, Interval counts, Activity heatmap, or Pie chart. The pie uses completed, rejected, failed (when outages are configured), and unfinished requests as mutually exclusive parts of the offered cohort. **Additional analysis** opens by default for completed runs and can be collapsed. Expand **Traffic inspection** below the analysis cards for keyboard rate-window and source-bucket selectors, the chart explanation, and the exact-data table. Configuration and results remain in the page's memory. The production build uses `npm run build:frontend`; building or running locally does not deploy the site.

Select **Export Scenario** to download the active configuration as JSON. **Import Scenario** opens a local file and shows a read-only preview when validation succeeds. Select **Start simulation** to run it, or **Return to presets** to restore your previous draft. A failed import preserves your draft and results. Scenario files contain configuration only and require the matching engine version. See [ADR 0010](docs/adr/0010-scenario-file-format.md).

After a completed sandbox run, select **Set as baseline** in **Experiment comparison**. Change a service setting and start another run. The comparison shows exact submitted settings and, when both runs finish with matching engine, model, seed, arrival settings, and observation window, shows how their metrics differ. **Inspect baseline metrics** opens the saved run's metrics on their own. **Replace baseline** pins the latest completed run. **Clear baseline** removes the pin. The baseline survives Reset and guided lessons during the current page session.

Run the project checks with:

```sh
npm run typecheck
npm test
npm run build
npm run build:frontend
npm run test:browser
```

On Windows, use `npm.cmd` if PowerShell does not run `npm`. Browser tests use installed Google Chrome and the existing production build, so run `build:frontend` first. The Node build writes to `dist/`; the static frontend build writes to `dist-web/`. See the [deployment runbook](docs/deployment.md) for GitHub Pages verification. The optional `npm run bench:m2` command builds and runs the local Node benchmark; see [BENCHMARKS.md](BENCHMARKS.md) for its workload, method, results, and limitations. The repository's `.npmrc` keeps the npm cache local.

## How it works

```text
Traffic generator → API server → database → completed
                        │            │
                        └─ rejection ┴─ rejection
```

The scheduler processes arrivals, service completions, and configured outage boundaries from a min-heap ordered by logical timestamp and insertion sequence. Each service has a fixed number of parallel slots and a bounded FIFO waiting queue; an arrival to a full stage is rejected. The API slot is released when the request is handed to the database, so this model does not represent an API thread blocked on a database call.

The engine is independent of browser APIs and presentation code. Its validated scenario, request states, seeded xorshift32 streams, and event handlers determine the results. See [ARCHITECTURE.md](ARCHITECTURE.md) for boundaries and [SIMULATION_MODELS.md](SIMULATION_MODELS.md) for exact behavior.

## Simulation correctness and limits

Logical time advances in integer milliseconds, independently of wall time. Within the same engine build and JavaScript environment, the same normalized configuration and seed reproduce event order and results across step sizes; stochastic sampling does not promise bit-identical results across different runtimes. Events at the same timestamp run in the order they were scheduled.

Metrics are computed from simulation events, with defined measurement windows and unfinished-request accounting. Runs can drain after the arrival window or end with a labeled partial result when cancelled or limited. The stochastic arrival model approximates Poisson traffic on a millisecond grid; it is not an exact continuous process. Version 3 adds one optional volatile-work outage per service; the model has no network delay or retries and does not report latency percentiles. These choices and metric definitions are documented in [SIMULATION_MODELS.md](SIMULATION_MODELS.md).

The browser runner caps each run at 10,000 requests, 30,000 processed and scheduled events each, 2,048 pending events, and 10,000 ms of simulated drain. These count limits are conservative starting values, not measured memory guarantees. An unresponsive Worker may be terminated by a wall-clock watchdog with no final result. The runner has no Pause, Resume, or Step controls.

## Roadmap

The browser workbench includes scheduled service outages, scenario import/export, guided investigations, and sandbox experiment comparison. Evaluating the guided investigations with 5–10 uncoached developers or students and broader accessibility review remain open. See [ROADMAP.md](ROADMAP.md).

## Documentation

- [Architecture](ARCHITECTURE.md) — boundaries, data flow, and design tradeoffs.
- [Simulation models](SIMULATION_MODELS.md) — timing, distributions, lifecycle, metrics, and limitations.
- [Request accounting examples](docs/request-accounting.md) — reproducible completed and budget-limited simulated runs.
- [Benchmarks](BENCHMARKS.md) — measured local Node results and methodology.
- [Implementation plan](IMPLEMENTATION_PLAN.md) and [roadmap](ROADMAP.md) — technical plans and project status.
- [v0.1.0 release notes](RELEASE_NOTES.md) — initial release scope and known limitations.
- [Architecture decisions](docs/adr/) — recorded decisions and alternatives.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, engineering expectations, and the pull request process. Participation follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security and license

See [SECURITY.md](SECURITY.md) for vulnerability reporting guidance. GitHub private vulnerability reporting has not yet been confirmed enabled; do not disclose sensitive details in a public issue.

ChaosLab software is licensed under the [Apache License 2.0](LICENSE). The [Code of Conduct](CODE_OF_CONDUCT.md) is adapted from Contributor Covenant 2.1 under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), a separate license. The frontend build includes the project license in `dist-web/LICENSE` and bundled dependency licenses in `dist-web/licenses.md`; review Worker dependencies separately when they change because Vite's report covers the main bundle.

Copyright 2026 Ali Akcin

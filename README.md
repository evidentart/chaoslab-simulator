<div align="center">

<h1 align="center"><img src="docs/assets/chaoslab-logo.svg" alt="ChaosLab" width="400"></h1>

**An open-source distributed-systems simulator.**

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Language: TypeScript](https://img.shields.io/badge/language-TypeScript-3178c6)](https://www.typescriptlang.org/)
![Status: early development](https://img.shields.io/badge/status-early%20development-58677a)

</div>

ChaosLab is a free, open-source, browser-side distributed-systems simulator for exploring how traffic, service capacity, and bounded queues affect request outcomes. It can be hosted as static files and runs locally without required accounts, a backend, paid services, or API keys. It does not access real infrastructure.

**Current status:** Run a traffic generator → API server → database model with fixed or stochastic inputs in the browser or from Node.js. Playwright covers the production browser flow in Chrome; broader accessibility review remains open. All results are **simulated**, not measurements of real systems.

## Features

Available today:

- A deterministic, integer-millisecond event scheduler with stable ordering for events at the same time.
- A two-stage request lifecycle with service capacity, bounded FIFO queues, completion, and rejection.
- Fixed traffic and service times, plus quantized-exponential arrivals and discrete-uniform service times using seeded random streams. Version 1 fixed scenarios remain supported.
- Validated configuration, execution budgets, drain limits, and labeled partial results for truncation or cancellation.
- Event-derived request, latency, throughput, utilization, and queue-length summaries, with Node-based model tests and runnable examples.
- A responsive browser workbench with fixed and stochastic presets, editable configuration, cancellation, and simulated results.
- A results dashboard with exact request outcomes, stage utilization and queue metrics, and completed-request latency summaries. Its Request activity chart shows exact offered, completed, and rejected counts: unconnected marks show exact interval counts on a shared scale, with denser runs combining adjacent source buckets by addition. The engine retains at most 128 source buckets; both displayed intervals and original buckets remain available in the data table. Hover or tap the chart, or expand bucket inspection for keyboard access. Drain events are included; incomplete runs are labeled partial.

Planned separately are scenario persistence and export, and an explicitly specified failure model. Retries, circuit breakers, load balancing, and richer topologies are exploratory; they are not implemented. See the [roadmap](ROADMAP.md).

## Getting started

The Node.js range declared in `package.json` is `^22.12.0 || ^24.0.0 || >=26.0.0`. The configured CI workflow targets Node.js 22; it does not cover the other declared versions. Use a compatible Node.js installation and npm. From the repository root:

```sh
npm ci
npm run demo
```

The demo builds the TypeScript project and prints JSON results for fixed and stochastic scenarios from [examples/run.ts](examples/run.ts). It simulates the model locally and does not contact infrastructure.

To view the browser runner locally:

```sh
npm run dev
```

Open the local address printed by Vite, choose a preset, and select **Start simulation**. Enter integer fields using whole-number digits. Configuration and results remain in the page's memory. The production build uses `npm run build:frontend`; building or running locally does not deploy the site.

Run the project checks with:

```sh
npm run typecheck
npm test
npm run build
npm run build:frontend
npm run test:browser
```

On Windows, use `npm.cmd` if PowerShell does not run `npm`. Browser tests use installed Google Chrome and the existing production build, so run `build:frontend` first. The Node build writes to `dist/`; the static frontend build writes to `dist-web/`. The optional `npm run bench:m2` command builds and runs the local Node benchmark; see [BENCHMARKS.md](BENCHMARKS.md) for its workload, method, results, and limitations. The repository's `.npmrc` keeps the npm cache local.

## How it works

```text
Traffic generator → API server → database → completed
                        │            │
                        └─ rejection ┴─ rejection
```

The scheduler processes arrivals and service completions from a min-heap ordered by logical timestamp and insertion sequence. Each service has a fixed number of parallel slots and a bounded FIFO waiting queue; an arrival to a full stage is rejected. The API slot is released when the request is handed to the database, so this model does not represent an API thread blocked on a database call.

The engine is independent of browser APIs and presentation code. Its validated scenario, request states, seeded xorshift32 streams, and event handlers determine the results. See [ARCHITECTURE.md](ARCHITECTURE.md) for boundaries and [SIMULATION_MODELS.md](SIMULATION_MODELS.md) for exact behavior.

## Simulation correctness and limits

Logical time advances in integer milliseconds, independently of wall time. Within the same engine build and JavaScript environment, the same normalized configuration and seed reproduce event order and results across step sizes; stochastic sampling does not promise bit-identical results across different runtimes. Events at the same timestamp run in the order they were scheduled.

Metrics are computed from simulation events, with defined measurement windows and unfinished-request accounting. Runs can drain after the arrival window or end with a labeled partial result when cancelled or limited. The stochastic arrival model approximates Poisson traffic on a millisecond grid; it is not an exact continuous process. The baseline does not model outages, network delay, or retries, and does not report latency percentiles. These choices and metric definitions are documented in [SIMULATION_MODELS.md](SIMULATION_MODELS.md).

The browser runner caps each run at 10,000 requests, 30,000 processed and scheduled events each, 2,048 pending events, and 10,000 ms of simulated drain. These count limits are conservative starting values, not measured memory guarantees. An unresponsive Worker may be terminated by a wall-clock watchdog with no final result. The runner has no Pause, Resume, or Step controls.

## Roadmap

- **M1–M2:** Headless engine, stochastic inputs, model validation, and local Node benchmarks implemented.
- **M2.5:** Repository foundation and CI workflow present; public-release review, approval, and private vulnerability-reporting verification remain open.
- **M3–M4:** Worker lifecycle, responsive browser workbench, and results dashboard implemented, with Node and Chrome regression coverage; broader accessibility review remains open.
- **M5A:** Deterministic service failure and recovery planned; not implemented.
- **M5B:** Scenario import/export and optional local persistence planned separately; not implemented.

Milestones are subject to separate scope decisions. See [ROADMAP.md](ROADMAP.md) and [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for status and acceptance criteria.

## Documentation

- [Architecture](ARCHITECTURE.md) — boundaries, data flow, and design tradeoffs.
- [Simulation models](SIMULATION_MODELS.md) — timing, distributions, lifecycle, metrics, and limitations.
- [Benchmarks](BENCHMARKS.md) — measured local Node results and methodology.
- [Implementation plan](IMPLEMENTATION_PLAN.md) and [roadmap](ROADMAP.md) — milestones and project status.
- [Architecture decisions](docs/adr/) — recorded decisions and alternatives.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, engineering expectations, and the pull request process. Participation follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security and license

See [SECURITY.md](SECURITY.md) for vulnerability reporting guidance. GitHub private vulnerability reporting has not yet been confirmed enabled; do not disclose sensitive details in a public issue.

ChaosLab software is licensed under the [Apache License 2.0](LICENSE). The [Code of Conduct](CODE_OF_CONDUCT.md) is adapted from Contributor Covenant 2.1 under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), a separate license. The frontend build includes the project license in `dist-web/LICENSE` and bundled dependency licenses in `dist-web/licenses.md`; review Worker dependencies separately when they change because Vite's report covers the main bundle.

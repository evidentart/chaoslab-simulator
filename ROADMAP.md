# Roadmap

ChaosLab is developed in small milestones. The status here describes implemented software, not delivery dates or commitments. See [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for acceptance criteria and [SIMULATION_MODELS.md](SIMULATION_MODELS.md) for current model semantics.

## Completed

- **M1 — Smallest executable simulation:** headless traffic generator → API server → database model, deterministic event scheduler, bounded queues and budgets, event-derived metrics, and tests.
- **M2 — Stochastic inputs and model validation:** quantized-exponential arrival gaps, discrete-uniform service durations, separately seeded streams, replay and statistical tests, and recorded local Node benchmarks.
- **M3 — Worker and application lifecycle:** versioned Worker transport, bounded execution, cancellation, validation, and recovery, with Node and native-browser parity tests.
- **M4A — Baseline browser runner:** responsive workbench, interactive fixed and stochastic scenarios, Worker execution, cancellation, Request Activity, Request Outcomes, Service Utilization, and detailed metrics, with headless Chrome checks. Broader accessibility verification remains open.

## Release preparation

- **M2.5 — Open-source foundation:** Apache 2.0 licensing, contributor guidance, community templates, security policy, and pull-request CI are present. Public-release review, release approval, and verification that private vulnerability reporting is enabled remain open.

## Upcoming

- **M4 — Web experience:** complete broader accessibility review, including documented native browser zoom observations and screen-reader testing. Chrome tests cover the production runner at both static base paths, keyboard interactions, and responsive layouts.

## Planned later

- **M5A — Deterministic service failure and recovery:** planned; not implemented. Define and approve separately versioned failure and recovery semantics before implementation.
- **M5B — Scenario import/export and optional local persistence:** planned; not implemented. Add versioned scenario import/export and optional bounded browser storage separately from M5A.
- Controlled scenario comparisons and experiment analysis after their model and measurement rules are specified.

## Exploratory

- Retries, breakers, load balancers, message queues, and richer topology or component models. Each would require its own semantics, resource bounds, and tests before implementation.

# Roadmap

ChaosLab is developed in small milestones. The status here describes implemented software, not delivery dates or commitments. See [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for acceptance criteria and [SIMULATION_MODELS.md](SIMULATION_MODELS.md) for current model semantics.

## Completed

- **M1 — Smallest executable simulation:** headless traffic generator → API server → database model, deterministic event scheduler, bounded queues and budgets, event-derived metrics, and tests.
- **M2 — Stochastic inputs and model validation:** quantized-exponential arrival gaps, discrete-uniform service durations, separately seeded streams, replay and statistical tests, and recorded local Node benchmarks.
- **M4A — Baseline browser runner:** interactive fixed and stochastic scenarios, Worker execution, cancellation, and simulated result summaries, with headless Chrome checks.

## Under implementation

- **M2.5 — Open-source foundation:** Apache 2.0 licensing, contributor guidance, community templates, security policy, and pull-request CI are present. Public-release review and verification of the private vulnerability reporting route remain open.
- **M3 — Worker and application lifecycle:** Worker transport is covered by Node and Chrome tests, including direct-engine parity and cancellation. Local validation of the exported snapshot passed the Node and Chrome browser suites.

## Upcoming

- **M4 — Web experience:** complete broader accessibility review, including documented native browser zoom observations and screen-reader testing. Chrome tests cover the production runner at both static base paths, keyboard interactions, and responsive layouts.

## Planned later

- **M5 — Persistence, export, and failure model:** versioned scenario import/export, optional bounded browser storage, and separately versioned fail/recover semantics.
- Controlled scenario comparisons and experiment analysis after their model and measurement rules are specified.

## Exploratory

- Retries, breakers, load balancers, message queues, and richer topology or component models. Each would require its own semantics, resource bounds, and tests before implementation.

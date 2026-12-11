# Roadmap

This roadmap describes implemented and planned capabilities, not delivery dates or commitments. See [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for technical plans and [SIMULATION_MODELS.md](SIMULATION_MODELS.md) for current model semantics.

## Completed

- **Smallest executable simulation:** headless traffic generator → API server → database model, deterministic event scheduler, bounded queues and budgets, event-derived metrics, and tests.
- **Stochastic inputs and model validation:** quantized-exponential arrival gaps, discrete-uniform service durations, separately seeded streams, replay and statistical tests, and recorded local Node benchmarks.
- **Worker and application lifecycle:** versioned Worker transport, bounded execution, cancellation, validation, and recovery, with Node and native-browser parity tests.
- **Baseline browser runner:** responsive workbench, interactive fixed and stochastic scenarios, Worker execution, cancellation, Request Activity, Request Outcomes, Service Utilization, and detailed metrics, with headless Chrome checks. Broader accessibility verification remains open.
- **Changing workloads and results hierarchy:** deterministic phased arrivals and a Traffic surge preset, four Request Activity chart types, compact KPIs and supporting model/utilization/outcome cards, with exact counts and deeper analysis retained in disclosures. Additional analysis opens for completed runs. This adds workload changes, not service failures or reliability policies.

- **Deterministic service failure and recovery:** model version 3 implements one optional outage per service, loss of active/queued work, unavailable admission rejection, empty-capacity recovery, failed outcomes, and bounded observed-outage summaries. Existing no-outage scenarios retain their behavior; see ADR 0009 and the implementation evidence.
- **Scenario import/export:** local versioned JSON files preserve the complete validated configuration for read-only preview, explicit Start, and re-export. See ADR 0010.

## Next priority: one guided investigation

Design one database-related failure investigation that starts with observable API symptoms. First verify a concrete incident against existing simulation behavior and available evidence: the current model supports a scheduled database outage, failed work, and rejected admissions, but does not model an API thread blocked on a database call. Do not imply production fidelity or invent symptoms the engine does not produce.

The planned experience should guide learners through symptoms and evidence, competing hypotheses, a controlled change to one condition, reproducible replay, before/after comparison, and explanations of outcomes and tradeoffs. Define comparable configurations, seeds, measurement windows, and replay limits before drawing conclusions. Add comparison or request-level evidence only if it improves the lesson and follows from actual simulation events. These investigation and comparison capabilities are not implemented today.

Test the investigation with 5–10 uncoached developers or students, observe where they struggle, and use the findings to improve it before expanding to more challenges. Favor a focused addition to the existing workbench over a major redesign.

## Other ongoing work

- **Web experience:** complete broader accessibility review, including documented native browser zoom observations and screen-reader testing. Chrome tests cover the production runner at both static base paths, keyboard interactions, and responsive layouts.

## Planned later

- **Optional local persistence:** bounded browser storage for scenarios.
- Broader experiment analysis beyond the first investigation, informed by its evaluation and specified measurement rules.

## Exploratory

- Retries, breakers, load balancers, message queues, and richer topology or component models. Each would require its own semantics, resource bounds, and tests before implementation.

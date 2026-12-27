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
- **First guided investigation:** follow a drop in end-to-end completions under steady traffic, inspect API and database evidence, and compare the incident with earlier database recovery. The lesson uses event-derived results from two complete browser Worker runs.
- **Database saturation investigation:** locate queue-full rejections during a burst and compare how a larger database queue affects completions, waiting, and latency.
- **API latency investigation:** diagnose queueing during a burst with full request completion, then replay with an extra API slot and compare latency, utilization, and throughput.
- **Investigation hub:** choose any guided lesson from an optional recommended learning path and return to the sandbox with its state intact.
- **Sandbox experiment comparison:** keep one completed run as a baseline, inspect exact submitted setting changes, and compare aggregate results from complete runs with matching model, seed, arrivals, and observation window.

## Next priority: evaluate the guided investigations

Test the investigation with 5–10 uncoached developers or students before adding more challenges. Aim for at least 80% to identify the failing stage, cite evidence, and explain why earlier recovery reduces rejections while leaving the initial work loss unchanged. Revise recurring points of confusion before expanding.

For the saturation lesson, ask learners to identify queue-full rejections and explain how a larger queue can admit more requests while increasing latency and leaving processing capacity fixed. The learner pilot and manual UX and accessibility review are deferred.

## Other ongoing work

- **Web experience:** complete broader accessibility review, including documented native browser zoom observations and screen-reader testing. Chrome tests cover the production runner at both static base paths, keyboard interactions, and responsive layouts.

## Planned later

- **Optional local persistence:** bounded browser storage for scenarios.
- Broader experiment analysis beyond the guided lessons and sandbox comparisons, informed by learner evaluation and specified measurement rules.

## Exploratory

- Retries, breakers, load balancers, message queues, and richer topology or component models. Each would require its own semantics, resource bounds, and tests before implementation.

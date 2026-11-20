# ADR 0002: Deterministic discrete-event engine

**Status:** Accepted and implemented through M2

**Date:** 2026-11-01

## Context

Traffic, queueing, service completion, and later outages are changes at discrete logical times. The model needs exact ordering, replayable results, explicit partial-run behavior, and metrics derived from events rather than animation frames.

## Decision

Model version 3 service failure/recovery, completion cancellation, and outage tie
construction are specified by [ADR 0009](0009-service-outages.md). The scheduler's
timestamp/insertion-sequence ordering remains unchanged.

Use a single-threaded logical event loop with an integer-millisecond clock and a binary min-heap keyed by `(timestamp, insertion sequence)`. Typed handlers update request and service state atomically, schedule future events, and update metric accumulators. Use a specified seeded integer PRNG for stochastic options; fixed baseline inputs use no random draws. Enforce positive delays, safe-integer time arithmetic, queue/capacity limits, event/request/memory budgets, a drain cutoff, and cooperative cancellation between steps. The exact baseline semantics are in SIMULATION_MODELS.md.

Run the engine independently of React and browser APIs. The Worker runs chunks of the same engine and transports progress and results; Worker scheduling must not change model output.

## Consequences

- Stable event order makes tie cases and seeded runs reproducible and testable.
- A heap gives `O(log E)` scheduling and removal for `E` pending events; state and aggregate metrics need memory proportional to live requests rather than a full event trace. Pending events and request records still require explicit caps.
- Integer milliseconds avoid floating-point timestamp drift but cannot represent sub-millisecond behavior. Model versioning is required if time resolution changes.
- FIFO finite queues are transparent, but the tandem-stage model does not simulate an API thread blocked on a database call. That alternative would have different capacity and latency behavior and needs a separate model decision.
- Cancellation and budgets can yield partial results; every consumer must show status and unfinished counts.

## Alternatives considered

| Alternative | Reason rejected for initial scope |
| --- | --- |
| Real-time timers or `requestAnimationFrame` as the simulation clock | Browser throttling and rendering cadence would alter results and make replay unreliable |
| Fixed time-step simulation | Processes empty intervals and requires a step size that can change event order or accuracy |
| Sort an array on every event | Simple initially, but avoidable `O(E log E)` repeated work and less predictable growth under traffic |
| Parallel event handling | Shared service state and tie ordering would need synchronization without improving the first browser-bound model |
| Unbounded detailed event log | Memory use would grow with total events and could crash a tab; bounded summaries and optional capped diagnostics are safer |

## Review trigger

M2 introduces a quantized-exponential input transform using logarithms while retaining integer event timestamps. ADR 0003 records that choice. Revisit the model when introducing failures, synchronous API/database occupancy, sub-millisecond event times, or additional distributions. Each change needs explicit event-order and metric definitions plus regression fixtures.

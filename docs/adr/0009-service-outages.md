# ADR 0009: Scheduled service failure and recovery

**Status:** Accepted and implemented.

## Decision

Model version 3 retains version 2 workloads and adds one optional outage per
service. Each pair satisfies `0 <= failureAtMs < recoveryAtMs <= horizon + drain`.
The policy is fixed: failure loses active work and the volatile FIFO queue;
admission while down is rejected; recovery restores empty original capacity.
This is an educational volatile-work crash model, not a durable transaction model.

Pre-schedule at most four boundaries, sorted by timestamp then API before database,
before the first arrival. Keep the `(timestamp, insertion sequence)` scheduler from
ADR 0002: failure wins a completion tie, recovery precedes tied admission, and an
outage covers `[failureAtMs,recoveryAtMs)`. All boundaries must run before natural
completion, even if the request cohort has ended. Normal budgets and cancellation
apply; configured recovery is not evidence that recovery executed.

Remove aborted completions from the heap without changing retained event IDs,
sequences, the clock, or lifetime scheduled counts. Failure clearing is atomic,
visits active work in service-start insertion order then queued work in FIFO order,
and never promotes work. Its cost is bounded by pending-event and live-request caps.

Add failed terminal accounting separately from admission rejection. Integrate
occupancy before clearing and downtime over `[0,T)`. Keep utilization's configured
capacity denominator and completed-only latency. Extend ADR 0005's bounded exact
traffic buckets with failed counts. Engine version becomes `m3.0.0`; old scenario
versions retain their decisions and random draws. Strict engine matching protects
the expanded result contract; Worker envelope version 1 remains unchanged.

## Alternatives and consequences

- Pause and retain requires remaining-duration tracking and resumption semantics.
- Letting active work finish models graceful withdrawal rather than a crash.
- Lazy no-op completions can prolong runs and consume budgets after work is lost.
- Changing heap priority would alter an existing ordering contract unnecessarily.
- Pre-scheduling is bounded to four events; it consumes normal event budgets and
  can extend coverage through recovery, coarsening existing traffic buckets.
- No retries, durable queues, timeouts, dependency-wide cancellation, randomized
  failures, backend, or new dependencies are included.

Browser controls are optional within each service's configuration. Results show
failed outcomes and observed boundary timestamps. New outage visualization is
deferred; all displayed counts come from actual transitions.

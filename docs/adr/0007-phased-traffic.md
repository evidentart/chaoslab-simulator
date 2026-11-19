# ADR 0007: Deterministic phased arrivals and the Traffic surge preset

**Status:** Accepted.

The count-step presentation described below was subsequently superseded by the activity timeline in ADR 0008; the phased-arrival decision remains current.

The layout description below records the initial implementation. The current wide layout places Request Activity beside a supporting column, with Additional analysis below; see README and IMPLEMENTATION_PLAN.md.

## Context

Healthy fixed-gap traffic should remain flat in the observed-rate view. Showing workload changes requires actual changing arrivals rather than altering constant data or adding chart motion. The existing engine generates one next arrival lazily and must retain its ordering, accounting, replay, and bounded execution.

## Decision

Extend model version 2 with `arrival: { kind: 'phased', horizonMs, phases: [{startMs,gapMs}, ...] }`. Require one to eight phases, positive integer gaps, a first start at zero, strictly increasing starts, and later starts before the horizon. A zero horizon allows the initial phase but processes no arrivals. Validate the exact aggregate arrival count against the existing 100,000-request domain cap. Browser runtime limits remain unchanged.

Within phase `[s,e)`, arrivals occur at `s + n*gapMs`, strictly before `e`. Each phase starts its own cadence; replace a previous phase's next candidate on or beyond `e` with one arrival at `e`, unless `e` is the final horizon. Never schedule two arrivals for an exact boundary. At most one next arrival is pending; phase lookup is bounded to eight entries. No random draws, new event kinds, special event priority, service resets, or metric changes are added.

Add the Traffic surge browser preset: horizon 10,000 ms; phase starts 0/2,000/4,000/6,000/8,000 ms; gaps 100/40/10/40/100 ms. API has two slots, eight waiting places, and fixed 8 ms service; database has one slot, twelve waiting places, and fixed 25 ms service. The database's nominal capacity is 40 completions/second. Changing the UI horizon moves phase starts to `floor(i*T/5)` while retaining gaps; require at least 5 ms. These are nominal cadences, not a guarantee of exact rates in short observation windows.

The preset completes with 340 offered, 232 completed, and 108 rejected requests, no unfinished requests, and 912 processed events. These are reproducible simulated fixture outcomes, not production measurements or a benchmark. The rolling chart derives its rise, saturation, rejection, and recovery solely from retained event counts. Its source alignment, 24-window limit, averaging, and exact-count inspection remain as specified in ADR 0006.

Engine version becomes `m2.2.0` because the accepted arrival contract expands. Model versions 1 and 2 remain accepted; Worker envelope version 1 and result shape are unchanged. Strict engine-version matching continues. Existing fixed and stochastic event behavior and random streams remain unchanged; no persisted export format exists to migrate.

## Consequences and alternatives

- A chart-only waveform would fabricate behavior and was rejected.
- Independent complete sub-runs would reset queues, lose work at boundaries, and hide recovery. One continuous engine run preserves service state across all phases.
- Pre-scheduling every arrival would increase pending-event memory and change existing scheduling mechanics. Lazy generation retains bounds and equal-time insertion ordering.
- Explicit absolute phase starts make Node execution and Worker validation auditable. The browser exposes one documented five-phase profile; it does not add a generic phase editor.
- No failures, retries, capacity changes, network delays, or new reliability policies are implemented.

The results panel emphasizes a full-width Request Activity plot above compact System Model, Service Utilization, and Request Outcomes cards. Deeper analysis remains available in disclosures, with the existing configuration layout retained apart from the added preset and arrival choice. Accessibility verification remains separate from automated tests.

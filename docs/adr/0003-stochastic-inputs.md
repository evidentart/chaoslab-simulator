# ADR 0003: Quantized stochastic inputs and split random streams

**Status:** Accepted and implemented in M2

**Date:** 2026-11-04

## Context

M1 has a safe integer-millisecond event clock and fixed traffic and service times. M2 needs meaningful variability without making step size or service congestion change the offered workload. A continuous Poisson process cannot be represented exactly on that clock while requiring positive integer gaps.

## Decision

Version 2 adds a quantized-exponential arrival choice calibrated to a per-millisecond event probability `q = ratePerSecond / 1000`. Its first gap places the initial arrival at `G-1`; later gaps are positive. Under ideal independent draws, the grid count is binomial rather than Poisson. API and database each gain an inclusive discrete-uniform service-duration choice sampled at actual service start. Version 1 remains valid and fixed.

Use xorshift32 streams derived from the validated seed with pinned `fmix32` salts for arrivals, API, and database. An arrival attempts admission, then generates the next arrival regardless of that admission's outcome. Fixed choices consume no random words. Uniform rejection sampling is capped at 32 words; exhaustion returns a labeled truncated result. `Math.log` and `Math.log1p` are permitted only in the arrival sampler; all event times remain safe integers. Exact formulas and draw order are specified in SIMULATION_MODELS.md.

## Consequences

- Replaying the same configuration and seed on the same engine build and JavaScript environment reproduces event order and metrics across step sizes.
- Changing service capacity, duration, or rejection does not change offered arrival timestamps when the run reaches the same horizon.
- The grid has at most one arrival per millisecond and less count variance than a continuous Poisson process. Finite PRNG words further discretize and bound the tail.
- xorshift32 and hash-derived streams are suitable for this educational model but do not establish physical statistical independence, cryptographic security, or production traffic fidelity.
- JS math implementations may differ at an integer rounding boundary across runtimes; cross-runtime bit identity is not promised.

## Alternatives considered

| Alternative | Reason not selected for M2 |
| --- | --- |
| Bounded uniform arrival gaps | Simple exact integers, but less aligned with the requested Poisson-like traffic |
| Continuous event times or multiple arrivals at one millisecond | Changes M1 clock and positive-gap invariants |
| One shared random stream | Service draw counts would change later arrival timestamps during scenario comparisons |
| Precompute every arrival | Uses memory proportional to the full workload instead of lazy scheduling |
| Additional statistics or randomness libraries | No demonstrated need for the bounded initial model |

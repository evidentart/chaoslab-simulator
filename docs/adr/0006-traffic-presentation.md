# ADR 0006: Rolling observed rates with exact source-count inspection

**Status:** Accepted. Supersedes the presentation portion of ADR 0005; collection and result contracts remain unchanged.

The count-step renderer below was superseded by ADR 0008. The current selector also offers source-interval bars and an outcome pie, as described in README; the rolling-rate derivation remains current.

## Context

Grouping the healthy 1000 ms, 20 ms arrival-gap scenario into 48 ms count intervals yields alternating 2/3 counts. Diagonal midpoint connections turn these binning differences into repeated triangular peaks. The counts are exact, but that representation suggests workload volatility that is absent from the regular arrival schedule. Dividing those same intervals by duration alone preserves the oscillation.

## Decision

Use a presentation-only rolling observed-rate primary view and an explicit Interval counts view. Derive rates from whole source buckets, preserving all source counts and their reconciliation with run totals. Do not add event history, infer timestamps, change the engine or Worker contract, or add a chart dependency.

Target one fifth of the covered arrival period, round upward to a 1/2/5 time duration and then to a whole source-bucket count, and clamp to eligible data. Plot at most 24 deterministic trailing windows at their exclusive ends, including the first and last eligible windows. Divide exact counts by each window's actual duration. The precise endpoint rule and boundary handling are specified in SIMULATION_MODELS.md.

Exclude a partial run's final source bucket from rates because its last timestamp may be incomplete. Preserve its processed counts in the source view and table. Leave rates unavailable if no eligible bucket remains. Complete runs retain shortened final windows using actual durations. Never split a bucket at the arrival horizon.

Use restrained marked straight connections as visual guides, with no area fills or extrapolation before the first observation. With four or fewer arrivals, show rate markers without connections. Counts use unfilled interval steps. Keep explicit units, stable scales while filtering, full-window rate tooltips, independent keyboard rate/source inspection, pointer/touch support, and the exact source table. Responsive geometry must not affect observations.

## Alternatives and consequences

- Better count intervals alone remain sensitive to event phase and duration. Choosing widths from fixed arrival gaps would not generalize to stochastic traffic.
- A rate view alone is less useful for sparse runs and for auditing the observations hidden by averaging.
- Arbitrary sliding boundaries require estimating event allocation within source buckets; whole-bucket alignment avoids that assumption.
- Cubic or monotone interpolation adds unobserved intermediate values and implementation complexity. Wider observation windows address the demonstrated artifact without requiring curved paths.
- Rolling observations overlap, are correlated, can hide brief bursts, and cannot be summed to reconcile totals. Their duration and overlap must be explained.
- Rates can remain nonzero into drain, and coarse source resolution can retain binning effects. No claim of instantaneous or production throughput is made.
- Output remains bounded to 24 rate windows, 128 source buckets, three series, and a native source table. These bounds are not a measured performance or memory benchmark.

No configuration, protocol, engine-version, dependency, or persistence migration is required. Native zoom, screen-reader speech, forced colors, and rendered contrast need separate documented manual verification.

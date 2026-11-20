# ADR 0005: Bounded event-derived traffic buckets

**Status:** Accepted for collection and the result contract. The original presentation decision below is superseded by [ADR 0006](0006-traffic-presentation.md).

## Decision

[ADR 0009](0009-service-outages.md) extends collection with a separate failed
request counter under engine `m3.0.0`, retaining the 128-bucket bound and exact
merging. Earlier three-series presentation choices remain historical.

Collect offered arrivals and terminal completions/rejections at their existing engine sites. Keep at most 128 aligned buckets, starting at 1 ms and doubling their width when necessary. Merge adjacent counts by addition. Extend coverage through the arrival horizon on complete runs and include the last observed integer timestamp using an exclusive end. Label partial runs and their possibly incomplete final timestamp explicitly.

Add the summary to the final result only, validate it at the Worker boundary, and use engine version `m2.1.0` for the extended result shape. Preserve configuration and protocol-envelope versions and all existing simulation decisions. Use an SVG interval-count chart, a keyboard selector, and a native exact-data table without a new chart dependency. The presentation sums consecutive source buckets into at most 24 displayed intervals and plots exact counts at interval midpoints with thin straight connections and subtle area fills. Connections are explicitly labeled visual guides, not observations between points. Points represent grouped interval counts rather than event timestamps or rates; the selector and table retain the original source buckets. The final displayed interval can be shorter and therefore is not directly comparable as a rate.

## Alternatives and consequences

- Individual event history would increase memory and transfer costs with workload size and is unnecessary for three count series.
- Fixed 1 ms buckets could allocate enormous sparse arrays; widths based on the full permitted drain would unnecessarily coarsen short runs.
- Sampling and interpolating would invent or lose counts. Exact merging preserves counts but reduces temporal resolution; buckets can span the arrival horizon.
- The bound limits both collector memory and final serialization/rendering size. Old consumers expecting the previous strict result shape require the matching engine version. No persisted result format is currently implemented.

Exact interval definitions, coverage, and partial-run limitations are documented in SIMULATION_MODELS.md. Native zoom and screen-reader behavior require separate manual verification.

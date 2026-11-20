# ADR 0008: Source-bucket activity timeline

**Status:** Accepted; supersedes the count-step presentation in ADR 0006.

The selector subsequently gained explicit Interval counts (grouped source-bucket bars) and Pie chart views. The heatmap remains available, but its original workload-specific default was superseded: all workloads now initially use Rate trend. See README for the current interface.

Fixed arrivals can produce a flat rolling rate even while the retained buckets show useful arrival, completion, and rejection patterns. A non-overlapping bar chart exposes counts, but three series require grouping or overlapping marks, and narrow displays make 128 buckets difficult to compare. A three-row source-bucket timeline separates the series, retains the source resolution, and makes sparse and zero-rejection intervals visible without suggesting precise event timestamps. Rolling rates remain useful for changes in stochastic and phased traffic.

The timeline displays one cell for every retained source bucket and each visible series. Cells span the actual half-open bucket bounds, including a shortened final bucket. Opacity is relative to the maximum count in that row; colors and intensities are not comparable between rows. A dim cell represents zero processed events, not missing data. A partial run's final cell may be incomplete, and the existing partial warning and exact inspection identify that limitation. The source slider and table expose actual numerical counts; pointer and touch select the source bucket. No event times are inferred within a cell.

Originally fixed arrivals initially used the timeline, while stochastic and phased arrivals used the rate trend. An explicit chart-view selection persists across subsequent runs in the current page session. All views and series filtering remain available for all workloads; no engine, Worker, or result contract changes are required.

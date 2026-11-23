# v0.1.0 release notes

ChaosLab is a free, browser-side simulator for exploring how a simplified traffic generator, API server, and database behave under load. Runs execute locally in a Web Worker; no account, backend, API key, or real infrastructure is required. Results are simulated, not production measurements.

## Included

- Fixed and seeded stochastic workloads, plus a phased Traffic surge preset.
- Parallel service capacity, bounded FIFO queues, service durations, admission rejection, and bounded execution.
- Optional scheduled API and database outages that lose active and queued work, reject admissions while unavailable, and recover to empty capacity.
- Event-derived request outcomes, traffic activity, latency summaries, queue depth, and service utilization, including partial-run accounting.
- A configurable browser workbench with cancellation, four Request Activity views, exact source counts, and detailed run metrics. The engine also runs headlessly in Node.

## Assumptions and limitations

- The route is fixed. The API slot is released at database handoff; network delay, retries, load balancing, and durable crash recovery are not modeled.
- Logical time uses integer milliseconds. Stochastic arrivals approximate a continuous process on that grid. Replay is intended for the same engine build and JavaScript environment; cross-runtime bit-identical results are not guaranteed.
- Latency summaries describe completed requests and do not include percentiles. Failed, rejected, and unfinished requests remain distinct. Cancellation or execution limits can produce partial results.
- Browser limits bound request and event counts, not physical memory. A watchdog can terminate an unresponsive Worker without a final result.
- Scenario import/export, persistence, comparison, tracing, topology editing, and Pause/Step are not available. See [the roadmap](ROADMAP.md).
- Automated browser checks cover selected keyboard, validation, and responsive behavior. Native zoom, forced colors, and Windows Narrator still require the documented manual review; no accessibility conformance is claimed.

See [simulation models](SIMULATION_MODELS.md) for event ordering, distributions, outage boundaries, metrics, and limitations, and [security reporting](SECURITY.md) for the current disclosure route.

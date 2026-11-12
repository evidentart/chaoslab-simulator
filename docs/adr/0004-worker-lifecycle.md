# ADR 0004: Bounded Worker lifecycle

**Status:** Accepted for the M4A Worker foundation; browser integration has headless Chrome coverage.

## Decision

Use one dedicated module Worker per explicitly started run. Validate versioned messages and configuration on both sides. Execute the existing engine in batches of 256 events, yielding to the Worker message loop between batches. Send at most one progress message per 100 ms and only aggregate event count and logical time. Runtime and controller each settle once, discard scheduled work, and release references. Run IDs and Worker identity reject stale responses.

Apply browser ceilings of 30,000 processed events, 30,000 scheduled events, 2,048 pending events, 10,000 requests, and 10,000 ms of simulated drain. These count-based limits are conservative unmeasured defaults, not a byte-level memory guarantee. The Worker uses no diagnostic transitions. Neither wall-clock scheduling nor the watchdog changes model decisions.

Cancel cooperatively between batches to obtain the engine's real partial result. If the Worker does not finish within 30 seconds, or acknowledge cancellation within 2 seconds, terminate it and report an error with no result. Timers may be delayed by page suspension. Controller construction and subscription do not start work; the React panel creates and disposes a controller in effect setup and cleanup and starts runs only on user action.

## Alternatives considered

- A synchronous `runToEnd()` blocks the Worker message loop and cannot observe a cancellation message until completion.
- Immediate termination for normal cancellation loses the engine's partial result.
- Streaming event histories or live request objects increases clone and memory cost without being needed for the first interface.
- A dependency for Worker transport or browser tests is unnecessary for the foundation; fake-port tests cannot replace later native-browser verification.

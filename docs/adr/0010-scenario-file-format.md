# ADR 0010 · Scenario JSON file format

**Status** — Implemented for local scenario import/export. Local persistence is a separate feature.

## Envelope and version policy

A scenario file represents the initial simulation configuration, including the seed and all execution budgets. Its root object requires exactly three members.

| Member | Meaning in the initial implementation |
| --- | --- |
| `formatVersion` | Integer `1` identifies this file layout and decoding contract. |
| `engineVersion` | String `"m3.0.0"` identifies the engine used to export the configuration. The importer requires an exact match to its current `ENGINE_VERSION`. |
| `config` | A complete browser-valid scenario. Its required integer `modelVersion` selects model 1, 2, or 3 on this engine. |

File format, engine behavior, model shape, and Worker protocol version evolve independently. Reject unknown file and model versions and engine mismatches with specific messages. Version 1 defines no automatic migrations. Any later migration must be explicit about how it preserves or changes semantics and covered by fixtures. Export the actual validated config with its original model version. Matching version strings identify compatibility under this policy. Replay assumes the same engine build and a supported matching JavaScript environment.

## Configuration and validation

The current [domain schema](../../src/domain/config.ts) owns per-field ranges and cross-field rules. The [browser scenario schema](../../src/application/worker-protocol.ts) adds execution limits. This table inventories the permitted keys. Each listed key is required within its variant.

| Object | Keys and variants |
| --- | --- |
| Model 1 config | `modelVersion`, `seed`, `arrival`, `api`, `database`, `limits`. |
| Model 2 config | Same top-level keys as model 1, with the arrival and service shapes below. |
| Model 3 config | Model 2 keys plus `outages`, containing `api` and `database`. Each is null or an object with `failureAtMs` and `recoveryAtMs`. |
| Model 1 arrival and services | Arrival uses `horizonMs` and `gapMs`. Each service uses `capacity`, `queueCapacity`, and `durationMs`. |
| Models 2–3 arrival | `kind` and `horizonMs`, plus `gapMs` for `fixed`, `ratePerSecond` for `quantized_exponential`, or `phases` for `phased`. Each phase has `startMs` and `gapMs`. |
| Models 2–3 services | `capacity`, `queueCapacity`, and `duration`. Duration has `kind` and either `durationMs` for `fixed` or `minMs` and `maxMs` for `discrete_uniform`. |
| Limits for every model | `maxDrainMs`, `maxProcessedEvents`, `maxScheduledEvents`, `maxPendingEvents`, and `maxRequests`, with browser maxima of 10,000 ms, 30,000, 30,000, 2,048, and 10,000 respectively. |

- Require one UTF-8 JSON object without a byte order mark and at most 16,384 bytes, including whitespace. Check the browser file's byte size before reading. Reject invalid UTF-8 and malformed JSON. Cap nesting at five levels of containers, counting the root as one, and arrays at eight entries. The deepest current case is a phase object within its array. The eight-phase maximum, strict object shapes, and short canonical numeric encodings fit comfortably in this byte budget.
- Reject duplicate names in every object, including names spelled with equivalent JSON escapes. Reject missing and unknown fields at every level, including keys from another variant. Validate token-level constraints before decoding can obscure duplicate names or round integer tokens. A bare `JSON.parse` call does not enforce those constraints.
- Integer positions require unsigned decimal integer tokens, safe-integer values, and their domain bounds. Seeds range from 1 through 4,294,967,295. Timing fields use integer logical milliseconds. Reject strings, null for numeric fields, signs, decimal fractions, exponent spelling at integer positions, and values outside bounds. The single noninteger position, `ratePerSecond`, uses finite JavaScript binary64 JSON numbers in the inclusive range 0.001–100. Its range is evaluated after conversion to binary64.
- Validate the decoded config using `browserScenarioSchema`. In particular, the domain checks the 100,000 arrival-cohort cap, phase order and positive gaps, ordered service duration bounds, and a safe horizon-plus-drain cutoff. An outage requires `0 <= failureAtMs < recoveryAtMs <= horizonMs + maxDrainMs`. A valid scenario can still hit its runtime budget and return a partial result. Never fill, round, clamp, strip, or replace invalid input to make it runnable.
- Report a concise reason plus the field path where applicable, such as `config.limits.maxRequests exceeds the browser limit (10,000)`. A syntax error can report a position without echoing the file. Distinguish an unsupported version, structural error, invalid config, and oversized file.

## Application boundary

The browser checks the local file size before reading it. The codec enforces the byte limit again, checks JSON tokens and structure, then passes the decoded configuration through the shared browser schema. The workbench uses the validated config directly for the read-only preview, explicit Start, and Export. This preserves model 1, custom phase arrays, model 3 with two null outages, and lower budgets. **Return to presets** restores the prior editable draft. The application controller and Worker validate at their run boundaries.

File selection and validation make no network request and never start a simulation. A rejected file leaves the active configuration, draft, and results intact. Export produces configuration-only JSON with canonical integer tokens and verifies its UTF-8 size and round-trip. The form treats typed signed zero as logical zero before validation. A signed-zero value already present in an in-memory configuration cannot be exported exactly and produces an error. Result data, chart state, request traces, cancellation position, and persistence are outside the contract.

Equivalent parsed inputs, seed, budgets, engine build, and JavaScript environment determine the run. Stochastic results can differ across runtimes at rounding boundaries. Replay of a cancelled run also requires its cancellation point. The format does not preserve a run snapshot or guarantee bit-for-bit results across environments.

## Complete accepted examples

**Model 1 fixed, minimum seed.** The request budget of one is valid and this workload reaches it, producing a partial result.

```json
{
  "formatVersion": 1, "engineVersion": "m3.0.0",
  "config": {
    "modelVersion": 1, "seed": 1,
    "arrival": {"horizonMs": 10, "gapMs": 3},
    "api": {"capacity": 1, "queueCapacity": 1, "durationMs": 2},
    "database": {"capacity": 1, "queueCapacity": 1, "durationMs": 4},
    "limits": {"maxDrainMs": 10000, "maxProcessedEvents": 30000, "maxScheduledEvents": 30000, "maxPendingEvents": 2048, "maxRequests": 1}
  }
}
```

**Model 2 stochastic, maximum seed and browser budgets.** The fractional rate and uniform service bounds are valid.

```json
{
  "formatVersion": 1, "engineVersion": "m3.0.0",
  "config": {
    "modelVersion": 2, "seed": 4294967295,
    "arrival": {"kind": "quantized_exponential", "horizonMs": 500, "ratePerSecond": 20.5},
    "api": {"capacity": 1, "queueCapacity": 2, "duration": {"kind": "discrete_uniform", "minMs": 2, "maxMs": 5}},
    "database": {"capacity": 1, "queueCapacity": 2, "duration": {"kind": "fixed", "durationMs": 4}},
    "limits": {"maxDrainMs": 10000, "maxProcessedEvents": 30000, "maxScheduledEvents": 30000, "maxPendingEvents": 2048, "maxRequests": 10000}
  }
}
```

**Model 3 custom schedule and an outage.** A future Start uses both phase entries and the supplied limits.

```json
{
  "formatVersion": 1, "engineVersion": "m3.0.0",
  "config": {
    "modelVersion": 3, "seed": 42,
    "arrival": {"kind": "phased", "horizonMs": 10, "phases": [{"startMs": 0, "gapMs": 2}, {"startMs": 5, "gapMs": 3}]},
    "api": {"capacity": 1, "queueCapacity": 2, "duration": {"kind": "fixed", "durationMs": 1}},
    "database": {"capacity": 1, "queueCapacity": 2, "duration": {"kind": "fixed", "durationMs": 4}},
    "limits": {"maxDrainMs": 20, "maxProcessedEvents": 100, "maxScheduledEvents": 100, "maxPendingEvents": 16, "maxRequests": 20},
    "outages": {"api": null, "database": {"failureAtMs": 3, "recoveryAtMs": 6}}
  }
}
```

## Complete rejection examples

Envelope version checks precede model and field validation. Each line below is a separate complete input.

```jsonl
{"formatVersion":2,"engineVersion":"m3.0.0","config":{}}
{"formatVersion":1,"engineVersion":"m2.2.0","config":{}}
{"formatVersion":1,"engineVersion":"m3.0.0","config":{"modelVersion":4}}
```

An opaque extra key and a missing required field each fail strict config validation. Here the API service has an unknown `retries` key and lacks `durationMs`.

```json
{"formatVersion":1,"engineVersion":"m3.0.0","config":{"modelVersion":1,"seed":1,"arrival":{"horizonMs":10,"gapMs":3},"api":{"capacity":1,"queueCapacity":1,"retries":2},"database":{"capacity":1,"queueCapacity":1,"durationMs":4},"limits":{"maxDrainMs":10000,"maxProcessedEvents":30000,"maxScheduledEvents":30000,"maxPendingEvents":2048,"maxRequests":10000}}}
```

This config exceeds the browser request ceiling.

```json
{"formatVersion":1,"engineVersion":"m3.0.0","config":{"modelVersion":1,"seed":1,"arrival":{"horizonMs":10,"gapMs":3},"api":{"capacity":1,"queueCapacity":1,"durationMs":2},"database":{"capacity":1,"queueCapacity":1,"durationMs":4},"limits":{"maxDrainMs":10000,"maxProcessedEvents":30000,"maxScheduledEvents":30000,"maxPendingEvents":2048,"maxRequests":10001}}}
```

All three number errors below are grounds for rejection. The seed exceeds the uint32 maximum, the horizon exceeds the safe-integer maximum, and the gap is fractional.

```json
{"formatVersion":1,"engineVersion":"m3.0.0","config":{"modelVersion":1,"seed":4294967296,"arrival":{"horizonMs":9007199254740992,"gapMs":1.25},"api":{"capacity":1,"queueCapacity":1,"durationMs":2},"database":{"capacity":1,"queueCapacity":1,"durationMs":4},"limits":{"maxDrainMs":10000,"maxProcessedEvents":30000,"maxScheduledEvents":30000,"maxPendingEvents":2048,"maxRequests":10000}}}
```

These separate inputs fail for a duplicate decoded key, excessive nesting, excessive array length, and malformed JSON, respectively.

```text
{"formatVersion":1,"format\u0056ersion":1,"engineVersion":"m3.0.0","config":{}}
{"formatVersion":1,"engineVersion":"m3.0.0","config":{"a":{"b":{"c":{"d":{}}}}}}
{"formatVersion":1,"engineVersion":"m3.0.0","config":{"phases":[0,1,2,3,4,5,6,7,8]}}
{"formatVersion":1,"engineVersion":"m3.0.0","config":{},}
```

For the exact byte boundary, use the complete model 1 example without its final newline. Append ASCII spaces up to a total of 16,384 UTF-8 bytes for an accepted file. Append one extra space for an oversized file rejected before reading. Use the model 1 example with seed `0`, `"1"`, or `1.0000000000000001` as separate rejection fixtures. The last would round to 1 if converted before checking its token. A separate cohort rejection fixture sets that example's horizon to 100001 and gap to 1.

## Acceptance coverage

- Exercise byte and structural boundaries, invalid UTF-8 and JSON, escaped duplicate keys, strict keys and missing values, unsupported versions, numeric token and range checks, phase and outage cross-field checks, and browser budget limits.
- Round-trip all model versions, including custom phased schedules, model 3 with null outages, maximum seed, and below-default budgets. Compare parsed config values and same-environment engine outcomes, including a runtime-truncated result.
- In production browser tests at root and subpath, open a valid file and verify preview and the absence of Worker startup, network traffic, and persistence during import. Start explicitly and compare the submitted config with the file. Verify rejection leaves the previous draft and results intact and a later valid file can still be run.

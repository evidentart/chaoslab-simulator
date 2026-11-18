# Starter issue drafts for review

Eight proposed issues, grounded in the current roadmap, documentation, source, and tests at commit `58c09bd21d20ba8792cf6ecad337a7c100a2357d`. These historical drafts correspond to published issues [#1](https://github.com/evidentart/chaoslab-simulator/issues/1), [#2](https://github.com/evidentart/chaoslab-simulator/issues/2), [#3](https://github.com/evidentart/chaoslab-simulator/issues/3), [#4](https://github.com/evidentart/chaoslab-simulator/issues/4), [#5](https://github.com/evidentart/chaoslab-simulator/issues/5), [#6](https://github.com/evidentart/chaoslab-simulator/issues/6), [#7](https://github.com/evidentart/chaoslab-simulator/issues/7), and [#8](https://github.com/evidentart/chaoslab-simulator/issues/8). Suggested labels are proposals, not a claim that the labels already exist. The scopes below are suggestions for review, not delivery commitments or evidence of defects.

For every issue: anyone may comment "I'm working on this", begin without approval or assignment, fork the repository, push to their own fork, and open a pull request without prior permission or write access to the main repository. Comments do not reserve an issue or grant exclusive ownership. Discussion of larger changes is encouraged but is not mandatory. The maintainer reviews pull requests and decides whether to merge them. Follow [CONTRIBUTING.md](../CONTRIBUTING.md), including its testing, licensing, and security standards.

## 1. Document how to run browser tests in installed Chrome and Edge

**Suggested labels:** `documentation`, `good first issue`

**Difficulty:** Beginner

**Problem / motivation:** `playwright.config.mjs` now selects a browser through `CI_BROWSER_CHANNEL`, and CI has separate Chrome and Edge checks. The contributor guide mentions separate Edge configuration but does not show the available environment variable. Contributors need reproducible local commands.

**Scope:** Update the browser-testing paragraph of `CONTRIBUTING.md` with PowerShell and POSIX shell examples. Keep the existing setup, licensing, and security instructions.

**Suggested approach:** Read `playwright.config.mjs` and `.github/workflows/ci.yml`. Document building the frontend first, the default Chrome command, and selecting `msedge` through `CI_BROWSER_CHANNEL`. Show how to restore or unset the variable after use. Explain that these commands require an already installed browser and do not download one.

**Acceptance criteria:**

- Examples cover Chrome and Edge on PowerShell and a POSIX shell, including restoring the default selection.
- Commands match current scripts and configuration, and distinguish building from running tests.
- The PR records which commands and installed browser versions were actually tried; unavailable environments are explicitly identified.
- No global tools, automatic browser downloads, or claims of unperformed checks are introduced.

## 2. Add a worked example explaining completed, rejected, and unfinished requests

**Suggested labels:** `documentation`, `good first issue`

**Difficulty:** Beginner

**Problem / motivation:** `SIMULATION_MODELS.md` defines exact accounting and measurement windows, but newcomers may benefit from a small worked explanation connecting configuration to result counters. This is an explanation improvement, not a change to model behavior.

**Scope:** Add a concise guide under `docs/`, linked from the README, using the current fixed two-stage model. Explain a completed run and a bounded partial run. Keep detailed semantics in `SIMULATION_MODELS.md` as the source of truth.

**Suggested approach:** Start from `tests/fixture.ts`, the hand-calculated scenarios in `tests/engine.test.ts`, and `examples/run.ts`. Reuse an existing scenario where practical. Derive the expected timeline by hand and verify it with the existing Node runner or tests; explain why work can finish after the arrival horizon.

**Acceptance criteria:**

- Each example includes its full configuration, seed, model version, limits, and reproducible command or existing test reference.
- Counter arithmetic satisfies `offered = completed + rejected + unfinished`; the guide distinguishes stage acceptance from completion.
- The partial example explains unfinished work without treating it as failed or assigning it a completed-request latency.
- The PR records verification of displayed numbers and identifies them as simulated results, with no production-performance claim.

## 3. Record a Windows Narrator review of the simulation workflow

**Suggested labels:** `accessibility`, `help wanted`

**Difficulty:** Intermediate; requires access to Windows Narrator

**Problem / motivation:** `docs/accessibility-review.md` explicitly leaves Narrator verification incomplete. Automated keyboard and Worker tests cannot establish what a screen reader actually announces. No particular speech defect is assumed.

**Scope:** Perform and document the existing screen-reader checklist using installed Chrome and Edge where available. Cover labels and hints, invalid configuration, Start, Cancel, partial results, and result navigation.

**Suggested approach:** Serve a fresh production build using the checklist instructions. Use the fixed and stochastic presets and specified invalid inputs. Record observed speech and focus behavior. Use a safely induced Worker-load failure only if practical; otherwise record that scenario as blocked. Open focused follow-up reports for confirmed barriers rather than speculating from ARIA alone.

**Acceptance criteria:**

- The record includes date, commit, OS, browser and Narrator versions, scaling, viewport, inputs, steps, and actual observations.
- Each scenario has pass/fail/blocked status; untested browsers or scenarios are marked explicitly.
- Error associations, status announcements, cancellation focus, and partial-result meaning are covered.
- Confirmed barriers have reproducible descriptions; no general WCAG conformance claim is made from this review.

## 4. Document native zoom, keyboard, and forced-colors usability observations

**Suggested labels:** `accessibility`, `usability`, `help wanted`

**Difficulty:** Intermediate

**Problem / motivation:** The accessibility record contains owner-reported successful zoom checks without environment details and an earlier blocked manual matrix. The automated 200% CSS-zoom test is separate evidence. A repeatable manual record would make remaining usability limits easier to assess.

**Scope:** Run the existing native browser zoom and keyboard checklist at 100%, 200%, and 400%, plus a focused forced-colors inspection. This issue covers visual and keyboard observations; issue 3 covers Narrator speech.

**Suggested approach:** Follow `docs/accessibility-review.md` in installed Chrome and Edge as available. Include configuration, validation, cancellation, completed and partial results, chart bucket inspection, and the `/chaoslab/` base path. Inspect focus visibility, clipping, horizontal scrolling, and distinguishable chart/table information. Preserve dated historical evidence when adding a new record.

**Acceptance criteria:**

- Record browser versions, commit, OS scaling, actual viewport, native zoom, and forced-colors mode for each scenario.
- Cover Tab/Shift+Tab access, visible focus, control and error readability, results reflow, and chart data access.
- Mark each scenario pass/fail/blocked with observations and reproduction steps for confirmed failures.
- Distinguish CSS zoom, native zoom, and manual visual inspection; do not infer full accessibility conformance.

## 5. Extend the bounded conservation test grid to parallel service capacities

**Suggested labels:** `testing`, `simulation`, `help wanted`

**Difficulty:** Intermediate

**Problem / motivation:** `tests/engine.test.ts` already checks conservation and resource bounds across a small fixed-input grid with service capacity 1. A focused extension to parallel API/database capacities would strengthen regression coverage without claiming an existing correctness bug.

**Scope:** Extend that grid or add a small complementary table covering independent API/database capacities above 1, zero/nonzero waiting queues, and complete/partial results. Preserve existing hand-calculated ordering and FIFO fixtures.

**Suggested approach:** Use the existing fixture helpers, `invariantChecks`, and bounded horizons. Choose a small explicit set of cases, including overlapping completions and a request/event budget stop. Assert accounting and per-service occupancy bounds independently of diagnostic output. Avoid a large Cartesian product or a new test dependency.

**Acceptance criteria:**

- Cases include API capacity greater than database capacity and the reverse, with both zero and nonzero queue capacity.
- Each result satisfies conservation; complete runs have no unfinished requests, and partial runs retain correct status and accounting.
- Peak active/waiting counts stay within the configured capacity and queue bounds, and cases are small enough for routine CI.
- Test names identify the behavior; failures identify the configuration. Existing typecheck and Node tests pass without changing model semantics or expected values merely to match output.

## 6. Expand stochastic replay checks across a small seed and batch-size matrix

**Suggested labels:** `testing`, `determinism`, `simulation`

**Difficulty:** Intermediate

**Problem / motivation:** Replay is already tested for a stochastic fixture across event batch sizes, and traffic tests check timeline replay. A bounded matrix of explicit seeds and mixed input distributions would extend that coverage. This does not imply replay is broken or promise equality across different JavaScript runtimes.

**Scope:** Extend existing engine replay tests for several fixed nonzero uint32 seeds and mixed fixed/stochastic arrival and service choices. Include a budget-truncated case. Reuse existing tests and fixtures rather than creating a separate suite that repeats them.

**Suggested approach:** Compare complete results from `runScenario` and `SimulationEngine.runToEnd` with batch sizes such as 1, 7, and 1024 in the same process. Hold diagnostic settings and limits constant. Use a short explicit seed list, not wall time or `Math.random()`, and include traffic summaries in equality checks.

**Acceptance criteria:**

- Each chosen scenario and seed reproduces the same full result, including stop reason, counters, and traffic buckets, across batch sizes and repeated runs.
- At least one mixed-distribution scenario and one budget-truncated scenario are covered, with asserted expected run status.
- Tests remain bounded, report the seed/configuration on failure, and use no timing thresholds or unseeded randomness.
- Existing PRNG vectors, ordering fixtures, typecheck, and Node tests remain valid; documentation retains the same-build and same-environment replay limitation.

## 7. Specify deterministic service failure and recovery semantics

**Suggested labels:** `design`, `simulation`, `enhancement`

**Difficulty:** Advanced

**Problem / motivation:** Failure and recovery are planned in `ROADMAP.md` and `IMPLEMENTATION_PLAN.md`; they are not implemented. Before adding events or controls, the model needs explicit semantics for failed services, requests, accounting, and deterministic replay.

**Scope:** Propose a focused design document or ADR and hand-worked acceptance scenarios for scheduled failure/recovery of the existing API/database stages. This issue delivers a specification, not application controls or an engine implementation.

**Suggested approach:** Build on the current scheduler, request lifecycle, seeded streams, budgets, and versioned contracts. Compare alternatives for active and queued requests, admission while failed, and recovery. Recommend one coherent model and explain tradeoffs. Discussion is encouraged; contributors can independently submit a design PR.

**Acceptance criteria:**

- Define logical timestamps and equal-time ordering relative to arrivals/completions, repeated/overlapping failures, recovery, and horizon/drain boundaries.
- Specify active/queued request treatment, terminal reasons, capacity restoration, stale completion handling, and conservation/metric equations.
- Specify input validation, bounded failure schedules and event budgets, cancellation/truncation behavior, configuration/engine/protocol versioning, and baseline compatibility.
- Provide hand-calculated timelines with expected outcomes and a proposed test matrix for replay, Worker/direct-engine parity, and failure boundaries.
- Explicitly defer retries, breakers, topology editing, UI implementation, and other reliability policies; mark the capability as proposed throughout.

## 8. Design a versioned scenario import/export format and validation contract

**Suggested labels:** `design`, `enhancement`

**Difficulty:** Intermediate to advanced

**Problem / motivation:** Scenario import/export and optional persistence are planned, not shipped. Sharing reproducible configurations needs a bounded, versioned format and clear rejection behavior before file controls or storage are added.

**Scope:** Draft a format proposal and validation examples for configuration-only JSON import/export. Keep optional local persistence as a separate follow-up; this issue does not implement uploads, downloads, or storage.

**Suggested approach:** Review `src/domain/config.ts`, browser limits in `src/application/worker-protocol.ts`, and current seed/version requirements. Propose an envelope separating file format version from model version. Document how an accepted file becomes normalized configuration and what is required to reproduce it with the same engine/environment.

**Acceptance criteria:**

- Include complete example payloads and expected accepted/rejected outcomes for supported versions, unknown versions, missing/extra fields, invalid seeds/numbers, oversized files, and over-budget scenarios.
- Specify byte/structure limits, allowed fields, migration or explicit rejection rules, and useful error behavior without silently coercing invalid input.
- State that import validates before running and makes no network request; opening a file must not automatically start a simulation.
- Preserve current configuration compatibility and browser execution bounds, and distinguish the scenario format from saved results or deterministic replay guarantees across runtimes.
- List future parser/round-trip/browser tests and implementation boundaries; documentation continues to describe import/export and persistence as planned.

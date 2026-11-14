# Browser accessibility review

Automated browser tests cover selected keyboard interactions, validation, Worker execution, cancellation, responsive widths, and 200% CSS zoom. They do not verify native browser zoom or screen-reader speech, and they do not establish WCAG conformance.

Local validation of the exported snapshot passed typecheck, 95 Node tests, both builds, and 15 Chrome Playwright tests. The owner reports successful native browser zoom checks at 100%, 200%, and 400%; the environment, scenarios, and observations remain undocumented. Windows Narrator and broader screen-reader verification remain incomplete. Record the environment, scenarios, and actual observations for manual checks.

## Verification record — 2026-11-14

The initial commit `e8f40f1059c7b7f8c5127fb58bea54382cd962e6` passed its GitHub Actions Verify job, including typecheck, Node tests, both builds, and browser tests. This is a CI result, not a manual accessibility review.

On Windows build 26300.9974 with Node 22.21.0, the existing Playwright suite passed 15/15 tests in installed Chrome 157.0.8103.52 and 15/15 in installed Edge 157.0.4341.46, using a fresh frontend build. Edge used a temporary configuration changing only the browser channel. These headless tests include selected keyboard and validation assertions, cancellation, viewport widths of 320, 375, 768, and 1440 CSS pixels, and 200% CSS zoom. They do not establish native browser zoom, observed speech, complete keyboard access, or visual contrast. The test named for Chrome's Worker parity also ran in Edge under that configuration.

| Manual scenario | Chrome | Edge |
| --- | --- | --- |
| Keyboard-only navigation, errors, run, cancellation, and results | Blocked | Blocked |
| Native zoom at 100%, 200%, and 400% | Blocked | Blocked |
| Windows Narrator: labels, errors, status, focus, and results | Blocked | Blocked |
| Narrow viewport, enlarged text, and reflow inspection | Blocked | Blocked |
| Rendered contrast, focus visibility, and forced colors | Blocked | Blocked |

All manual scenarios were blocked because this session had no interactive desktop or audio observation. The installed browsers and Narrator were not manually operated; operating-system scaling and interactive viewport were not observed. No Narrator speech, visual pass/fail, or accessibility conformance is inferred from the automated runs. The earlier owner-reported zoom checks above are separate from this blocked manual matrix.

## Preparation

Build with `npm run build:frontend`, then run `node browser-tests/server.mjs` from the repository root. Open `http://127.0.0.1:4178/` in installed Chrome and Edge; the same build is also served at `http://127.0.0.1:4178/chaoslab/`. Stop the server after the review. Use an approximately 1280 × 1024 CSS-pixel viewport at 100% zoom when the display permits; record the actual viewport and operating-system scaling.

## Native browser zoom and keyboard

In each browser, use its own zoom controls at 100%, 200%, and 400%. At each level, navigate with Tab and Shift+Tab; select and edit both presets; submit an empty seed; run a valid configuration; and cancel an active run using horizon `10000` and arrival gap `1`. Inspect completed and partial results. Record whether controls, focus indicators, error text, and results remain visible and usable without unintended horizontal scrolling. Repeat a valid run at `/chaoslab/`, then restore the original zoom level. Inspect narrow viewports (including 320 and 375 CSS pixels), enlarged text, rendered contrast, and Windows forced colors separately.

Use [WCAG 2.2 reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html), [resize text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html), and [focus not obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) as review references; a checklist pass is not a full conformance evaluation.

## Screen reader

With Windows Narrator in each browser, navigate headings, labels, hints, controls, status, and results. Submit an empty seed and a cohort error (horizon `100001`, gap `1`); observe whether each error and its context are announced. Run and cancel a scenario, then inspect the partial-result explanation and unfinished count. Verify failure and recovery where practical, and note what is actually announced, repeated, or omitted, including focus after Start and Cancel. Use [WCAG 2.2 status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) as a reference.

## Evidence to record

For each scenario record date, commit, operating system and scaling, browser and version, viewport, zoom, screen reader and version where applicable, steps, observed result, and pass/fail/blocked status. Link each confirmed failure to its fix and regression test. Record scenarios that could not be performed as blocked; do not infer screen-reader announcements from ARIA or automated tests.

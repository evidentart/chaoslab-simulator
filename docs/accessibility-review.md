# Browser accessibility review

Automated browser tests cover selected keyboard interactions, validation, Worker execution, cancellation, responsive widths, and 200% CSS zoom. They do not verify native browser zoom or screen-reader speech, and they do not establish WCAG conformance.

Local validation of the exported snapshot passed typecheck, 95 Node tests, both builds, and 15 Chrome Playwright tests. The owner reports successful native browser zoom checks at 100%, 200%, and 400%; the environment, scenarios, and observations remain undocumented. Windows Narrator and broader screen-reader verification remain incomplete. Record the environment, scenarios, and actual observations for manual checks.

## Preparation

Build with `npm run build:frontend`, then run `node browser-tests/server.mjs` from the repository root. Open `http://127.0.0.1:4178/` in installed Chrome; the same build is also served at `http://127.0.0.1:4178/chaoslab/`. Stop the server after the review. Use an approximately 1280 × 1024 CSS-pixel viewport at 100% zoom when the display permits; record the actual viewport and operating-system scaling.

## Native browser zoom and keyboard

Use Chrome's own zoom controls at 100%, 200%, and 400%. At each level, navigate with Tab and Shift+Tab; select and edit both presets; submit an empty seed; run a valid configuration; and cancel an active run using horizon `10000` and arrival gap `1`. Inspect completed and partial results. Record whether controls, focus indicators, error text, and results remain visible and usable without unintended horizontal scrolling. Repeat a valid run at `/chaoslab/`, then restore the original zoom level.

Use [WCAG 2.2 reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html), [resize text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html), and [focus not obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) as review references; a checklist pass is not a full conformance evaluation.

## Screen reader

With an available screen reader and Chrome, navigate headings, labels, hints, controls, status, and results. Submit an empty seed and a cohort error (horizon `100001`, gap `1`); observe whether each error and its context are announced. Run and cancel a scenario, then inspect the partial-result explanation and unfinished count. Verify failure and recovery where practical, and note what is actually announced, repeated, or omitted, including focus after Start and Cancel. Use [WCAG 2.2 status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) as a reference.

## Evidence to record

For each scenario record date, commit, operating system and scaling, browser and version, viewport, zoom, screen reader and version where applicable, steps, observed result, and pass/fail/blocked status. Link each confirmed failure to its fix and regression test. Record scenarios that could not be performed as blocked; do not infer screen-reader announcements from ARIA or automated tests.

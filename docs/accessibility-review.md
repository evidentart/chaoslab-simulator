# Browser accessibility review

Request Activity provides an explicit Rate trend / Interval counts / Activity heatmap / Pie chart selector, separate native rate-window and source-bucket inspection controls, and an exact source table inside **Traffic inspection**. Input hints can be revealed with **Show field guidance**. The owner reported approving the earlier dashboard in manual visual review; that report does not establish approval of the rolling-rate revision. Native zoom, Windows Narrator, rendered contrast, and forced-colors usability still require documented manual review.

Automated browser tests cover selected keyboard interactions, validation, Worker execution, cancellation, responsive widths, and CSS zoom. They do not verify native browser zoom or screen-reader speech, and they do not establish WCAG conformance.

## Investigation hub CSS zoom observation

An automated Chrome check previously found document-level horizontal overflow with the investigation hub open at a 320-pixel viewport and 200% CSS zoom on the page body. A regression now checks this case after wrapping investigation buttons, the topology tag, and footer text. The hub check passed at a 640-pixel viewport with 200% CSS zoom and forced-colors emulation, corresponding to 320 CSS pixels of effective width. Native browser zoom and manual accessibility review remain owner-deferred.

## Automated follow-up and manual review deferral — 2026-12-07

Keyboard activation of **Skip to content** on the production subpath previously failed to focus the main landmark. The main and results fragment targets now accept link-driven focus without adding Tab stops. The regression activates both links with Enter and checks focus and navigation into and back out of the chart controls.

The follow-up suite also checks a 320 CSS-pixel viewport at `/chaoslab/` with Playwright forced-colors emulation. It verifies the visible skip link and focus outline, the seed input's accessible description and connected validation alert, the completed-run status, the time bucket slider's changing accessible value, access to the exact-count table, and no document-level horizontal overflow. The existing keyboard cancellation case now checks the Cancelled status, partial-result explanation, and unfinished count in the run summary.

The production Playwright suite passed 39/39 in Chrome 159.0.8154.59 and 39/39 in Edge 158.0.4370.61 on Windows build 26300.9974. Each suite ran headless through `npm.cmd run test:browser` with its installed browser channel.

The owner deferred the original manual reviews in [#3](https://github.com/evidentart/chaoslab-simulator/issues/3) and [#4](https://github.com/evidentart/chaoslab-simulator/issues/4). The follow-up did not observe Windows Narrator speech or focus with Narrator active, native Chrome and Edge zoom at 100%, 200%, or 400%, or keyboard and forced-colors behavior on an interactive Windows desktop. The dated manual checklists and earlier observations remain below.

## Release preparation automated checks — 2026-11-22

On the release-preparation working tree based on `f5469b8cc63c3552def20761bf68593f5e0eb345`, the production Playwright suite passed 37/37 cases in installed Chrome and 37/37 in Edge, with clean process exits. It covers selected keyboard, validation, cancellation, chart inspection, responsive widths, and CSS zoom.

A separate headless Playwright check at `/chaoslab/` and 320 CSS pixels emulated forced colors in Chrome 158.0.8127.36 and Edge 158.0.4370.33. In each browser, the first Tab focused the visible skip link with a solid computed outline; an empty seed produced connected invalid state and an alert; a corrected run completed; and no document-level horizontal overflow was observed. This was automated media emulation, not manual Windows forced-colors review or a complete focus/contrast audit. The attempted source-slider selector matched no control, so it provides no additional chart-keyboard evidence. Real native browser zoom and Narrator speech were not exercised. The owner-reported earlier native zoom observations remain separate and lack recorded environment and scenarios.

## Scheduled-outage manual review scenarios

For model version 3, keyboard-enable each service's optional outage, edit failure
and recovery times, and submit equal or beyond-cutoff times. Confirm Narrator
announces the connected field error and fixed loss policy. Run the documented
`[3,6)` database outage fixture; inspect separate Failed and Rejected outcomes,
the exact failed source counts in all chart views, and observed recovery. Cancel
a longer outage run and confirm planned recovery is not announced as observed.
Repeat at native 100%, 200%, and 400% zoom, with enlarged text and forced colors;
check the fourth heatmap row, diamond rate markers, table, pie legend, optional
controls, focus, and summary wrapping. Record actual observations. These manual
outage checks have not been performed.

The current heatmap uses a compact inspection card in reserved summary space above the plot. Pointer inspection leaves live announcements off; touch selection enables polite announcements, while keyboard selectors expose numerical `aria-valuetext`. Automated checks cover exact interval/count readouts, stable plot/card geometry, dropdown separation, and narrow-screen bounds. Actual assistive-technology speech remains unverified. The dated records below describe historical revisions, including earlier chart layouts.

For the results density refinement, Additional analysis opens for completed runs and remains a native disclosure. Automated Chrome and Edge checks exercised keyboard collapse/reopen with focus retained, a new completed run after collapse, and 320px layout; partial runs start closed. Fixed and surge desktop, mobile, and expanded-analysis captures were inspected. Narrator announcements and native zoom were not verified for this revision.

## Automated rate-chart record — 2026-11-19

Following the right-panel redesign and Traffic surge addition, the full production suites passed 28/28 cases in Chrome 158.0.8127.36 and 28/28 in Edge 157.0.4341.60 with clean exits outside the sandbox. The full-width chart precedes the compact System Model / Service Utilization / Request Outcomes row, and deeper analysis is explicitly expanded in acceptance tests. Additional coverage verifies the phased preset's real rate observations, exact counts, keyboard filtering/inspection, independent phase-validation feedback, and 320px reflow. Healthy/surge desktop, surge-chart, and 320px surge captures were inspected. These are automated and visual-capture observations, not native zoom or screen-reader evidence.

The complete production browser suite passed 27/27 cases in Chrome 158.0.8127.36 and 27/27 in Edge 157.0.4341.60, with clean exits outside the sandbox. New coverage includes flat healthy rates, engine-bucket agreement, sparse/stochastic observations, independent rate/source keyboard inspection, focus retention, Escape dismissal, filters, pointer and touch inspection, and unchanged observations through resize and 200%/400% CSS zoom. Container-based inspection reflow and header/model-label wrapping corrected demonstrated high CSS-zoom overflow. Desktop and 320px chart captures were inspected. Native zoom, Narrator speech, rendered contrast, and manual forced-colors usability were not verified for this revision.

## Rate and count review scenarios

Use horizon 1000 ms, fixed arrival gap 20 ms, API duration 5 ms, and database duration 8 ms. In Rate trend, verify the 200 ms window label, 50 requests/second offered and completed observations, zero rejections, and recognizable coincident series. Keyboard-select the first and last rate windows, then inspect source buckets independently. Verify announced window bounds, actual duration, rates, counts, and arrival/drain context. Escape should dismiss inspection without moving focus. Switch to Activity heatmap and verify explicit count units and continued source inspection/table access.

Repeat with the four-request fixed preset, stochastic traffic, a database bottleneck with drain, cancellation, and an empty horizon. Inspect the shortened-window and incomplete-final-bucket explanations. At native 100%, 200%, and 400% zoom, exercise all four chart types, expanded inspection, filters, and the source table in Chrome and Edge. Check visible focus, touch dismissal and vertical scrolling, marker shapes and line patterns in forced colors, and readability of coincident lines. Record actual Narrator speech rather than inferring it from ARIA attributes. CSS-zoom checks are separate evidence and do not replace these native zoom scenarios.

Also select Traffic surge, inspect the five-phase schedule explanation, and verify the chart's rise/rejection/recovery readouts. Navigate the new System model card and Additional analysis disclosure; confirm that latency, queues, and stage admissions remain discoverable and that collapse/expand does not lose keyboard focus. Test a horizon below 5 ms, its associated validation message, and changing back to Fixed gap without retaining an obsolete surge-specific error.

## Automated audit record — 2026-11-18

After cleanup, 23/23 cases passed in installed Chrome 158.0.8127.36 and 23/23 in Edge 157.0.4341.60, with clean process exits outside the sandbox. Tests cover layout at 320, 375, 390, 768, 1280, 1440, and 1920 CSS pixels, configuration collapse/reopening, field guidance, keyboard interval selection, cancellation focus, and separate completed/partial badge colors. Computed-style comparisons also exercised expanded inspection, tables, focus, forced colors, and CSS zoom while removing obsolete styling. These are automated checks, not observed screen-reader speech or a manual forced-colors review.

## Historical evidence

Historical local validation passed typecheck, 95 Node tests, both builds, and 15 Chrome Playwright tests. The owner reports successful native browser zoom checks at 100%, 200%, and 400%; the environment, scenarios, and observations remain undocumented. Windows Narrator and broader screen-reader verification remain incomplete. Record the environment, scenarios, and actual observations for manual checks.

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

These manual scenarios were not performed; operating-system scaling and interactive viewport were not recorded. No Narrator speech, visual pass/fail, or accessibility conformance is inferred from the automated runs. The earlier owner-reported zoom checks above are separate from this blocked manual matrix.

## Preparation

Build with `npm run build:frontend`, then run `node browser-tests/server.mjs` from the repository root. Open `http://127.0.0.1:4178/` in installed Chrome and Edge; the same build is also served at `http://127.0.0.1:4178/chaoslab-simulator/`. Stop the server after the review. Use an approximately 1280 × 1024 CSS-pixel viewport at 100% zoom when the display permits; record the actual viewport and operating-system scaling.

## Native browser zoom and keyboard

In each browser, use its own zoom controls at 100%, 200%, and 400%. At each level, navigate with Tab and Shift+Tab; select and edit all three presets; submit an empty seed; run a valid configuration; and cancel an active run using horizon `10000` and arrival gap `1`. Inspect completed and partial results. Record whether controls, focus indicators, error text, and results remain visible and usable without unintended horizontal scrolling. Repeat a valid run at `/chaoslab-simulator/`, then restore the original zoom level. Inspect narrow viewports (including 320 and 375 CSS pixels), enlarged text, rendered contrast, and Windows forced colors separately.

Use [WCAG 2.2 reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html), [resize text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html), and [focus not obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) as review references; a checklist pass is not a full conformance evaluation.

## Screen reader

With Windows Narrator in each browser, navigate headings, labels, hints, controls, status, and results. Submit an empty seed and a cohort error (horizon `100001`, gap `1`); observe whether each error and its context are announced. Run and cancel a scenario, then inspect the partial-result explanation and unfinished count. Verify failure and recovery where practical, and note what is actually announced, repeated, or omitted, including focus after Start and Cancel. Use [WCAG 2.2 status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) as a reference.

## Evidence to record

For each scenario record date, commit, operating system and scaling, browser and version, viewport, zoom, screen reader and version where applicable, steps, observed result, and pass/fail/blocked status. Link each confirmed failure to its fix and regression test. Record scenarios that could not be performed as blocked; do not infer screen-reader announcements from ARIA or automated tests.

# Release preparation: owner checks

Before authorizing publication, record the candidate commit and complete these checks. This is an evidence checklist, not an assertion that the checks passed.

- **Assets:** Confirm who created the [logo](assets/chaoslab-logo.svg), [favicon](../public/favicon.svg), and [dashboard icon paths](../src/components/DashboardIcon.tsx), and whether any third-party material requires attribution or a separate license. The logo and favicon appear in the initial clean-history commit; dashboard icons appear in commit `01bc9d3`. Commit history alone does not establish ownership.
- **Private vulnerability reports:** A confidential reporting address is documented in [SECURITY.md](../SECURITY.md). The owner must confirm mailbox delivery and monitoring. GitHub private vulnerability reporting has not been verified; enabling it or changing repository settings requires separate authorization.
- **Windows Narrator:** Follow the screen-reader scenarios in the [accessibility review](accessibility-review.md) in Chrome and Edge. Record actual speech and focus for labels, errors, Start, Cancel, partial and completed results, and chart inspection, together with OS, browser, Narrator version, scaling, viewport, date, and commit. Mark unavailable scenarios blocked.
- **Native zoom and forced colors:** In each installed browser use native 100%, 200%, and 400% zoom, and separately use Windows forced colors. Exercise keyboard navigation, validation, completed and cancelled results, all chart views, and `/chaoslab/`; record settings, focus visibility, clipping, horizontal scrolling, and results. CSS zoom and Playwright forced-colors emulation do not replace this review.
- **GitHub Actions:** In the signed-in Actions UI, inspect the CI run for the exact candidate commit and each job's conclusion and logs, including both browsers and dependency audit. The API returned HTTP 403 during preparation; local checks do not establish CI success.
- **Final release:** Recheck the candidate's tracked files and static output and approve publication, any tag/release, and any deployment separately. A private candidate does not establish a live deployment.

## Owner publication steps (pending)

1. Confirm the final commit and inspect its GitHub Actions results and job logs.
2. Confirm the confidential security email receives messages and is monitored.
3. Inspect the final GitHub README and documentation, and resolve the owner checks above.
4. When ready, manually change the repository visibility to public.
5. Verify the now-public repository contents.
6. Create and publish the `v0.1.0` GitHub Release and tag using [the release notes](../RELEASE_NOTES.md), with release title `ChaosLab v0.1.0`.
7. Confirm the published release and tag point to the intended commit.

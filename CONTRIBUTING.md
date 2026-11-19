# Contributing to ChaosLab

ChaosLab provides a headless simulation engine and a browser runner that executes the traffic generator → API server → database model in a Web Worker. The runner supports fixed, stochastic, and phased inputs and displays simulated results. Check [the roadmap](ROADMAP.md) and existing GitHub issues for context. Discussion of model changes or larger features is encouraged but is not required before starting work or opening a pull request.

## Find work and submit a pull request

1. Choose an issue or work on an improvement independently. You may comment "I'm working on this" to coordinate; comments do not reserve an issue or grant exclusive ownership. No approval or assignment is needed to begin.
2. Fork the repository, create a focused branch, and push your changes to your own fork. You do not need write access to the main repository.
3. Run the checks below, update tests and documentation as needed, and review your diff for generated files and personal data.
4. Open a pull request against ChaosLab's `main` branch without prior permission. Link a relevant issue if there is one, explain observable changes and model impact, and list the checks you actually ran. A maintainer will review the pull request and decide whether to merge it. Address review comments in the same pull request.

No Contributor License Agreement or Developer Certificate of Origin sign-off is required. Software contributions are governed by the project's [Apache 2.0 license](LICENSE). The [Code of Conduct](CODE_OF_CONDUCT.md) is adapted from Contributor Covenant 2.1 under the separate [CC BY 4.0 license](https://creativecommons.org/licenses/by/4.0/).

## Local setup

The Node.js range declared in `package.json` is `^22.12.0 || ^24.0.0 || >=26.0.0`; the configured CI workflow targets Node.js 22. Other declared versions are not covered by that workflow. Use project-local dependencies: `.npmrc` directs npm's cache to `.npm-cache/`, and `npm ci` installs locked dependencies in `node_modules/`. These directories and the `dist/` and `dist-web/` build outputs are Git-ignored.

From the repository root on Windows (PowerShell or Command Prompt):

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run build:frontend
npm.cmd run test:browser
npm.cmd run demo
```

On macOS or Linux, use `npm` in place of `npm.cmd`. The browser tests default to installed Google Chrome and serve the existing `dist-web/` build; rebuild the frontend after source changes before running them. They do not download a browser. To test installed Edge in PowerShell:

```powershell
$env:CI_BROWSER_CHANNEL = 'msedge'
try { npm.cmd run test:browser } finally {
    Remove-Item Env:CI_BROWSER_CHANNEL -ErrorAction SilentlyContinue
}
```

Run `npm run dev` to start the browser runner locally. The demo prints simulated results; neither it nor the runner provisions or accesses real infrastructure. The optional M2 benchmark command is `npm.cmd run bench:m2`; consult [BENCHMARKS.md](BENCHMARKS.md) before interpreting or changing benchmark claims.

## Engineering expectations

- Follow [ARCHITECTURE.md](ARCHITECTURE.md) and the existing [ADRs](docs/adr/). Keep domain and simulation code independent of React, browser APIs, Workers, storage, and presentation state; avoid circular dependencies.
- Read [SIMULATION_MODELS.md](SIMULATION_MODELS.md) before changing event, request, distribution, or metric behavior. Within the same engine build and JavaScript environment, the same normalized configuration, seed, and budgets must replay identically, including across step batch sizes.
- Use the specified seeded PRNG for model decisions; do not use `Math.random()`. Preserve request conservation, legal lifecycle transitions, FIFO and capacity bounds, event and request budgets, drain rules, and accurate partial-run accounting.
- Add meaningful tests for changed behavior, including event ordering, request accounting, capacity and queue bounds, budget limits, and cancellation or truncation where relevant. Cover Worker lifecycle or browser behavior when changing those boundaries. Preserve compatibility with existing configurations and do not change a fixture merely to accept an incorrect result.
- Update model and architecture documentation when behavior changes. Record significant architectural decisions and rejected options in an ADR. Describe simulated metrics and benchmark evidence accurately; do not claim browser performance from Node runs.
- Keep browser interactions accessible, including descriptive labels, visible focus, and honest loading, error, and partial-result states. Avoid nonfunctional controls or results presented as measurements of real systems.
- Use the [accessibility review checklist](docs/accessibility-review.md) to record manual browser zoom and screen-reader evidence separately from automated results.
- Add dependencies only when justified; check compatibility and licensing, pin project versions, and update the lockfile. Do not commit secrets, user data, dependency folders, caches, or build output.

Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md). Send conduct reports to its private contact. Follow [SECURITY.md](SECURITY.md) for vulnerability reports; the two reporting routes serve different purposes.

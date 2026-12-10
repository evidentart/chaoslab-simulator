# GitHub Pages deployment

The initial deployment was verified on December 9, 2026 at https://evidentart.github.io/chaoslab-simulator/ for commit `d35e5f67da130c7ae1ca5260117371461a46cfa8`. [CI and Pages deployment](https://github.com/evidentart/chaoslab-simulator/actions/runs/48440560337) passed. Headless Chrome and Edge loaded the public assets and Worker, ran fixed and seeded stochastic workloads, cancelled a run, and inspected results and navigation without browser errors.

The CI workflow builds the static frontend with the relative Vite base and tests it in Chrome and Edge. The Chrome job validates and uploads its tested `dist-web/` output on pushes to main. Deployment waits for the entire CI matrix and targets the protected `github-pages` environment. A superseded run skips deployment.

Run local checks with Node 22 and installed Chrome and Edge:

```powershell
npm.cmd run typecheck
npm.cmd test -- --reporter=dot --exclude '.vite/**'
npm.cmd run build
npm.cmd run build:frontend
$env:CI_BROWSER_CHANNEL = 'chrome'
npm.cmd run test:browser
$env:CI_BROWSER_CHANNEL = 'msedge'
npm.cmd run test:browser
git diff --check
```

Check `dist-web/` for HTML, favicon, CSS, JavaScript, the module Worker, LICENSE and licenses.md. CI validates these files and uploads only that directory.

After an authorized push, inspect the CI and Pages jobs for the pushed SHA. Verify the HTTPS site in Chrome and Edge, including asset and Worker responses, fixed and seeded stochastic runs, cancellation, results, navigation, console errors and network failures. Compare live asset hashes with the artifact when cached content or missing files appear. Inspect the failing job and environment permissions if deployment fails.

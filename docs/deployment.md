# GitHub Pages deployment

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

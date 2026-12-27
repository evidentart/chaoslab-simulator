import { expect, test } from '@playwright/test';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const panel = (page) => page.getByRole('region', { name: 'Experiment comparison' });
const results = (page) => page.getByRole('table', { name: /Run metrics · Change/, exact: false });
const settings = (page) => page.getByRole('table', { name: 'Submitted configuration differences' });
const seed = (page) => page.getByLabel('Random seed', { exact: true });
const duration = (page) => page.getByLabel('Database duration', { exact: true });

async function run(page, status = 'completed') {
  await button(page, 'Start simulation').click();
  await expect(page.getByRole('heading', { name: `Run ${status}`, exact: true })).toBeVisible();
}

for (const base of ['/', '/chaoslab-simulator/']) {
  test(`pins, replaces and clears a completed sandbox baseline at ${base}`, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 950 });
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto(base);
    await expect(button(page, 'Set as baseline')).toHaveCount(0);
    await run(page);
    await button(page, 'Set as baseline').press('Enter');
    const heading = panel(page).getByRole('heading');
    await expect(heading).toBeFocused();
    await expect(panel(page)).toContainText('Baseline · Run 1');
    await duration(page).fill('2');
    await run(page);
    await expect(settings(page).getByRole('row', { name: 'database.duration.durationMs 4 2' })).toBeVisible();
    await expect(results(page).getByRole('row', { name: 'Completed 4 4 0', exact: true })).toBeVisible();
    await expect(results(page).getByRole('row', { name: 'Window throughput 100 requests/s 200 requests/s +100 requests/s' })).toBeVisible();
    await expect(results(page).getByRole('row', { name: 'Database window utilization 80% 60% -20 pp', exact: true })).toBeVisible();
    await expect(results(page).locator('th[scope="col"]')).toHaveCount(4);
    await expect(results(page).getByRole('rowheader', { name: 'Completed', exact: true })).toBeVisible();
    await duration(page).fill('3');
    await expect(settings(page).getByRole('row', { name: 'database.duration.durationMs 4 2' })).toBeVisible();
    await expect(page.getByText('Previous run — configuration has changed.')).toBeVisible();
    await button(page, 'Explore investigations').click();
    await button(page, 'Start investigation: Database outage').click();
    await button(page, 'Return to simulator').click();
    await expect(button(page, 'Explore investigations')).toBeFocused();
    await expect(duration(page)).toHaveValue('3');
    await expect(results(page)).toBeVisible();
    await page.locator('body').evaluate((body) => { body.style.zoom = '2'; });
    await button(page, 'Replace baseline').press('Enter');
    await expect(heading).toBeFocused();
    await expect(panel(page)).toContainText('Baseline · Run 2');
    await expect(results(page)).toHaveCount(0);
    await button(page, 'Reset').click();
    await expect(panel(page)).toContainText('Baseline · Run 2');
    await expect(panel(page)).not.toContainText('Latest · Run');
    await run(page);
    await expect(results(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await button(page, 'Clear baseline').press('Enter');
    await expect(heading).toBeFocused();
    await expect(panel(page)).not.toContainText('Baseline · Run');
    await expect(page.getByRole('heading', { name: 'Run completed', exact: true })).toBeVisible();
    await button(page, 'Set as baseline').click();
    await page.reload();
    await expect(button(page, 'Clear baseline')).toHaveCount(0);
  });
}

test('shows exact differences without deltas for mismatched and imported partial runs', async ({ page }) => {
  await page.goto('/chaoslab-simulator/');
  await run(page);
  await button(page, 'Set as baseline').click();
  await seed(page).fill('2');
  await run(page);
  await expect(panel(page).getByRole('status')).toContainText('The random seeds differ.');
  await expect(settings(page).getByRole('row', { name: 'seed 1 2', exact: true })).toBeVisible();
  await expect(results(page)).toHaveCount(0);
  await panel(page).getByText('Inspect baseline metrics', { exact: true }).press('Enter');
  await expect(panel(page).getByRole('table', { name: 'Baseline run metrics' }).getByRole('row', { name: 'Completed 4', exact: true })).toBeVisible();
  const config = {
    modelVersion: 2, seed: 1, arrival: { kind: 'fixed', gapMs: 3, horizonMs: 10 },
    api: { capacity: 1, queueCapacity: 1, duration: { kind: 'fixed', durationMs: 2 } },
    database: { capacity: 1, queueCapacity: 1, duration: { kind: 'fixed', durationMs: 4 } },
    limits: { maxDrainMs: 0, maxProcessedEvents: 30_000, maxScheduledEvents: 30_000, maxPendingEvents: 2048, maxRequests: 10_000 },
  };
  const fileInput = page.locator('input[type=file]');
  await fileInput.setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{') });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(panel(page)).toContainText('Latest · Run 2');
  await fileInput.setInputFiles({ name: 'partial.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ formatVersion: 1, engineVersion: 'm3.0.0', config })) });
  await expect(page.getByRole('region', { name: 'Imported configuration' })).toBeVisible();
  await expect(panel(page)).toContainText('Latest · Run 2');
  await run(page, 'truncated');
  await expect(panel(page)).toContainText('Baseline · Run 1');
  await expect(panel(page).getByRole('status')).toContainText('Both runs must finish naturally');
  await expect(settings(page).getByRole('row', { name: 'limits.maxDrainMs 10000 0' })).toBeVisible();
  await expect(results(page)).toHaveCount(0);
  await expect(button(page, 'Replace baseline')).toHaveCount(0);
  await button(page, 'Return to presets').click();
  await expect(seed(page)).toHaveValue('2');
  await expect(panel(page)).toContainText('Baseline · Run 1');
});

test('keeps only the pin through pending, cancelled, timed-out and stale Worker results', async ({ page }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    const terminate = Worker.prototype.terminate;
    const setTimeout = window.setTimeout;
    const live = new Set();
    window.peakComparisonWorkers = 0;
    window.holdComparisonRun = false;
    window.setTimeout = function (callback, delay, ...args) {
      return setTimeout.call(this, callback, window.holdComparisonRun && delay === 2000 ? 50 : delay, ...args);
    };
    Worker.prototype.postMessage = function (message, ...args) {
      if (message.type === 'start') {
        live.add(this);
        window.peakComparisonWorkers = Math.max(window.peakComparisonWorkers, live.size);
        if (window.holdComparisonRun) {
          const send = (data) => this.dispatchEvent(new MessageEvent('message', { data: {
            protocolVersion: message.protocolVersion, runId: message.runId, ...data,
          } }));
          window.finishHeldRun = (cancelled) => {
            const engine = new window.ComparisonEngine(message.config);
            if (cancelled) engine.cancel();
            send({ type: 'finished', result: engine.runToEnd() });
          };
          queueMicrotask(() => send({ type: 'started' }));
          return;
        }
      }
      if (message.type === 'cancel' && window.holdComparisonRun) {
        if (window.holdComparisonRun === 'cancel') window.finishHeldRun(true);
        return;
      }
      return post.call(this, message, ...args);
    };
    Worker.prototype.terminate = function () {
      live.delete(this);
      return terminate.call(this);
    };
  });
  await page.goto('/');
  await run(page);
  await button(page, 'Set as baseline').click();
  await run(page);
  await expect(results(page)).toBeVisible();
  await page.evaluate(async () => {
    window.ComparisonEngine = (await import('/__test__/engine.js')).SimulationEngine;
    window.holdComparisonRun = 'cancel';
  });
  await button(page, 'Start simulation').click();
  await expect(panel(page).getByRole('status')).toContainText('Waiting for this run');
  await expect(results(page)).toHaveCount(0);
  await button(page, 'Cancel').click();
  await expect(page.getByRole('heading', { name: 'Run cancelled' })).toBeVisible();
  await expect(results(page)).toHaveCount(0);
  await page.evaluate(() => { window.holdComparisonRun = 'timeout'; });
  await button(page, 'Start simulation').click();
  await button(page, 'Cancel').click();
  await expect(page.getByRole('alert')).toContainText('Cancellation timed out');
  await expect(panel(page).getByRole('status')).toContainText('ended without a result');
  await page.evaluate(() => {
    window.finishHeldRun(false);
    window.holdComparisonRun = false;
  });
  await expect(results(page)).toHaveCount(0);
  await run(page);
  await expect(panel(page)).toContainText('Baseline · Run 1');
  await expect(panel(page)).toContainText('Latest · Run 5');
  await expect(results(page)).toBeVisible();
  expect(await page.evaluate(() => window.peakComparisonWorkers)).toBe(1);
});

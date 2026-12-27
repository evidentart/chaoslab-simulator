import { expect, test } from '@playwright/test';

const surgeConfig = {
  modelVersion: 2, seed: 1,
  arrival: { kind: 'phased', horizonMs: 10000, phases: [{ startMs: 0, gapMs: 100 }, { startMs: 2000, gapMs: 40 }, { startMs: 4000, gapMs: 10 }, { startMs: 6000, gapMs: 40 }, { startMs: 8000, gapMs: 100 }] },
  api: { capacity: 2, queueCapacity: 8, duration: { kind: 'fixed', durationMs: 8 } },
  database: { capacity: 1, queueCapacity: 12, duration: { kind: 'fixed', durationMs: 25 } },
  limits: { maxDrainMs: 10000, maxProcessedEvents: 30000, maxScheduledEvents: 30000, maxPendingEvents: 2048, maxRequests: 10000 },
};

const outageConfig = {
  modelVersion: 3, seed: 1, arrival: { kind: 'fixed', horizonMs: 10, gapMs: 2 },
  api: { capacity: 1, queueCapacity: 2, duration: { kind: 'fixed', durationMs: 1 } },
  database: { capacity: 1, queueCapacity: 2, duration: { kind: 'fixed', durationMs: 4 } },
  outages: { api: null, database: { failureAtMs: 3, recoveryAtMs: 6 } },
  limits: { ...surgeConfig.limits },
};

for (const base of ['/', '/chaoslab/', '/chaoslab-simulator/']) {
  test(`scheduled outage controls, outcomes and charts at ${base}`, async ({ page }) => {
    const failures = [];
    page.on('pageerror', (error) => failures.push(error.message));
    await page.goto(base);
    if (base === '/chaoslab-simulator/') {
      for (const selector of ['link[rel="icon"]', 'link[rel="stylesheet"]', 'script[type="module"]']) {
        const url = await page.locator(selector).evaluate((element) => element.href || element.src);
        expect(new URL(url).pathname.startsWith(base)).toBe(true);
        expect((await page.request.get(url)).ok()).toBe(true);
      }
      await expect(page.getByRole('navigation', { name: 'Simulation navigation' })).toBeVisible();
    }
    await page.getByLabel('Arrival gap', { exact: true }).fill('2');
    await page.getByLabel('API queue size', { exact: true }).fill('2');
    await page.getByLabel('API duration', { exact: true }).fill('1');
    await page.getByLabel('Database queue size', { exact: true }).fill('2');
    const toggle = page.getByRole('checkbox', { name: 'Schedule database outage' });
    await toggle.focus(); await page.keyboard.press('Space');
    const recovery = page.getByLabel('Database recovery time', { exact: true });
    await recovery.fill('3');
    await page.getByRole('button', { name: 'Start simulation' }).click();
    await expect(recovery).toHaveAttribute('aria-invalid', 'true');
    await expect(recovery).toHaveAttribute('aria-describedby', /simulation-databaseRecoveryAtMs-error/);
    await expect(page.getByRole('alert')).toContainText('Recovery must be after failure');
    await recovery.fill('6');
    await page.getByRole('button', { name: 'Start simulation' }).click();
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    await expect(page.locator('.accounting')).toHaveText('Offered = completed + rejected + failed + unfinished: 5 = 2 + 2 + 1 + 0');
    await expect(page.locator('.outage-summary')).toContainText('Failure observed at 3 ms; recovery observed at 6 ms');
    await expect(page.locator('.outage-summary')).toContainText('Lost active 1, queued 0; unavailable rejections 2.');
    const outcomes = page.locator('.results-supporting .outcome-list');
    await expect(outcomes.locator('li.failed')).toContainText('1');
    for (const [view, selector] of [['counts', '.activity-cell.traffic-failed'], ['bars', '.activity-bar.traffic-failed']]) {
      await page.getByLabel('Chart type').selectOption(view);
      expect(await page.locator(selector).evaluateAll((items) => items.reduce((sum, el) => sum + Number(el.getAttribute('data-count')), 0))).toBe(1);
    }
    await page.getByLabel('Chart type').selectOption('rate');
    await page.getByLabel('Show series').selectOption('failed');
    expect(await page.locator('.traffic-failed .activity-point').evaluateAll((items) => items.some((el) => Number(el.getAttribute('data-count')) > 0))).toBe(true);
    await page.locator('.traffic-inspection-disclosure > summary').click();
    await expect(page.getByRole('slider', { name: /Inspect rate window/ })).toHaveAttribute('aria-valuetext', /Failed/);
    await page.getByText(/^Traffic data table/).click();
    await expect(page.getByRole('columnheader', { name: 'Failed', exact: true })).toBeVisible();
    const failedCounts = await page.locator('.traffic-data tbody tr').evaluateAll((rows) => rows.reduce((sum, row) => sum + Number(row.lastElementChild.textContent.replaceAll(',', '')), 0));
    expect(failedCounts).toBe(1);
    await page.getByLabel('Chart type').selectOption('pie');
    await expect(page.locator('.activity-pie li.failed')).toContainText('20%');
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
    await page.getByLabel('Database failure time', { exact: true }).fill('4');
    await expect(page.getByText('Previous run', { exact: false })).toBeVisible();
    await expect(page.locator('.outage-summary')).toContainText('Failure observed at 3 ms');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(toggle).not.toBeChecked();
    await expect(recovery).toHaveCount(0);
    expect(failures).toEqual([]);
  });
}

test('outage errors preserve independent feedback and presets clear outages', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('checkbox', { name: 'Schedule API outage' }).check();
  await page.getByRole('checkbox', { name: 'Schedule database outage' }).check();
  await page.getByLabel('Database recovery time', { exact: true }).fill('10011');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByLabel('Database recovery time', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Database failure time', { exact: true }).fill('4');
  await expect(page.getByLabel('Database recovery time', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Starting preset').selectOption('surge');
  await expect(page.getByRole('checkbox', { name: 'Schedule API outage' })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Schedule database outage' })).not.toBeChecked();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

for (const base of ['/', '/chaoslab/', '/chaoslab-simulator/']) {
  test(`production runner completes and cancels with a native Worker at ${base}`, async ({ page }) => {
    const failures = [];
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('requestfailed', (request) => failures.push(`Failed request: ${request.url()}`));
    page.on('response', (response) => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`); });
    await page.goto(base);
    await expect(page.getByRole('heading', { name: 'Simulation configuration' })).toBeVisible();
    await page.getByLabel('Starting preset').selectOption('stochastic');
    await page.getByLabel('Starting preset').selectOption('fixed');
    await page.getByLabel('Simulation horizon').fill('10');
    const worker = page.waitForEvent('worker');
    await page.getByRole('button', { name: 'Start simulation' }).click();
    const activeWorker = await worker;
    expect(new URL(activeWorker.url()).pathname).toContain(`${base}assets/simulation.worker-`);
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    const completeColor = await page.getByRole('heading', { name: 'Run completed' }).evaluate((element) => getComputedStyle(element).color);
    await expect(page.getByText('Offered = completed + rejected + unfinished:')).toContainText('4 =');
    await page.getByText('Detailed run metrics', { exact: false }).click();
    await expect(page.getByText('Window throughput', { exact: true })).toBeVisible();
    await expect(page.getByText('End-to-end latency, completed requests only')).toBeVisible();

    await page.getByLabel('Simulation horizon').fill('10000');
    await page.getByLabel('Arrival gap').fill('1');
    await page.getByRole('button', { name: 'Start simulation' }).click();
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
    await expect(cancel).toBeEnabled();
    await expect(page.getByRole('status', { name: 'Simulation run status' })).toHaveText(/Starting|Running/);
    await cancel.click();
    await expect(page.getByRole('heading', { name: 'Run cancelled' })).toBeVisible();
    expect(await page.getByRole('heading', { name: 'Run cancelled' }).evaluate((element) => getComputedStyle(element).color)).not.toBe(completeColor);
    await expect(page.getByRole('status', { name: 'Simulation run status' })).toHaveText('Cancelled');
    await expect(page.getByText('This is a partial run.', { exact: false })).toBeVisible();
    await expect(page.getByText('Cancelled by visitor', { exact: false })).toBeVisible();
    await expect(page.getByText('Partial observations only.', { exact: false })).toBeVisible();
    await expect(page.getByLabel('Chart type')).toHaveValue('rate');
    await expect(page.locator('.activity-incomplete')).toHaveCount(1);
    await page.getByLabel('Chart type').selectOption('counts');
    await expect(page.locator('.partial-bucket-hatch')).toHaveCount(1);
    await page.getByLabel('Chart type').selectOption('rate');
    const stopText = await page.locator('.result-metadata').innerText();
    const stopMatch = stopText.match(/Logical stop ([\d,]+) ms/);
    if (!stopMatch) throw new Error('Missing partial stop timestamp');
    const stopMs = Number(stopMatch[1].replaceAll(',', ''));
    const rateEnds = await page.locator('.activity-point').evaluateAll((items) => items.map((p) => Number(p.getAttribute('data-time-ms'))));
    expect(rateEnds.every((end) => end <= stopMs)).toBe(true);
    expect(failures).toEqual([]);
  });
}

test('stochastic preset runs and reports its submitted configuration', async ({ page }) => {
  await page.goto('/chaoslab-simulator/');
  await page.getByLabel('Starting preset').selectOption('stochastic');
  await page.getByLabel('Random seed').fill('42');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await page.getByText('Submitted configuration', { exact: true }).click();
  await expect(page.getByText('Quantized-exponential, 20 requests/s', { exact: false })).toContainText('Seed 42');
});

test('native Worker results match the direct engine in Chrome', async ({ page }) => {
  await page.goto('/');
  const workerEvent = page.waitForEvent('worker');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  const workerUrl = (await workerEvent).url();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  const scenarios = [
    outageConfig,
    { ...outageConfig, outages: { api: { failureAtMs: 3, recoveryAtMs: 6 }, database: { failureAtMs: 3, recoveryAtMs: 6 } } },
    { ...outageConfig, arrival: { kind: 'quantized_exponential', horizonMs: 500, ratePerSecond: 100 }, outages: { api: { failureAtMs: 100, recoveryAtMs: 200 }, database: { failureAtMs: 150, recoveryAtMs: 250 } } },
    surgeConfig,
    { modelVersion: 1, seed: 1, arrival: { horizonMs: 20, gapMs: 3 }, api: { capacity: 1, queueCapacity: 1, durationMs: 2 }, database: { capacity: 1, queueCapacity: 1, durationMs: 4 }, limits: { maxDrainMs: 100, maxProcessedEvents: 1000, maxScheduledEvents: 1000, maxPendingEvents: 100, maxRequests: 100 } },
    { modelVersion: 2, seed: 42, arrival: { kind: 'quantized_exponential', horizonMs: 500, ratePerSecond: 20 }, api: { capacity: 1, queueCapacity: 2, duration: { kind: 'discrete_uniform', minMs: 2, maxMs: 5 } }, database: { capacity: 1, queueCapacity: 2, duration: { kind: 'discrete_uniform', minMs: 3, maxMs: 7 } }, limits: { maxDrainMs: 1000, maxProcessedEvents: 1000, maxScheduledEvents: 1000, maxPendingEvents: 1000, maxRequests: 1000 } },
  ];
  for (const config of scenarios) {
    const results = await page.evaluate(async ({ workerUrl, config }) => {
      const { runScenario } = await import('/__test__/engine.js');
      const direct = runScenario(config);
      const worker = new Worker(workerUrl, { type: 'module' });
      try {
        const result = await new Promise((resolve, reject) => {
          worker.onerror = () => reject(new Error('Native Worker failed'));
          worker.onmessage = ({ data }) => {
            if (data.type === 'finished') resolve(data.result);
            if (data.type === 'error') reject(new Error(data.message));
          };
          worker.postMessage({ protocolVersion: 1, runId: 1, type: 'start', engineVersion: direct.engineVersion, config });
        });
        return { direct: JSON.stringify(direct), worker: JSON.stringify(result) };
      } finally {
        worker.terminate();
      }
    }, { workerUrl, config });
    expect(results.worker).toBe(results.direct);
  }
});

test('a Worker loading error is announced and a later run recovers', async ({ page }) => {
  await page.route('**/assets/simulation.worker-*.js', (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('status', { name: 'Simulation run status' })).toHaveText('Failed');
  await expect(page.getByRole('alert')).toContainText('Simulation worker failed');
  await page.unroute('**/assets/simulation.worker-*.js');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Simulation run status' })).toHaveText('Completed');
});

test('keyboard navigation and invalid input provide connected feedback', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'ChaosLab home' })).toBeFocused();
  await page.getByLabel('Starting preset').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Random seed')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Simulation horizon')).toBeFocused();
  const seed = page.getByLabel('Random seed');
  await seed.fill('');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('alert')).toContainText('Random seed');
  await expect(seed).toHaveAttribute('aria-invalid', 'true');
  await expect(seed).toHaveAttribute('aria-describedby', /simulation-seed-error/);
  await expect(page.locator('#simulation-seed-error')).toHaveText('Enter a value.');
  await seed.fill('1');
  await expect(seed).not.toHaveAttribute('aria-invalid');
  await page.getByRole('button', { name: 'Start simulation' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Reset' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset' })).toBeFocused();
});

test('keyboard navigation lands on the main and results targets', async ({ page }) => {
  await page.goto('/chaoslab/');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  const resultsLink = page.getByRole('navigation', { name: 'Simulation navigation' }).getByRole('link', { name: 'Results' });
  await resultsLink.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#results-area')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Set as baseline' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Chart type')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Set as baseline' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Reset' })).toBeFocused();
});

test('forced-colors emulation preserves focus, feedback and traffic inspection at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/chaoslab/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await expect(skip).toHaveCSS('outline-style', 'solid');
  await expect(skip).toHaveCSS('outline-width', '3px');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  const seed = page.getByRole('textbox', { name: 'Random seed' });
  await expect(seed).toHaveAccessibleDescription('Nonzero 32-bit integer');
  await seed.fill('');
  const start = page.getByRole('button', { name: 'Start simulation' });
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Random seed: Enter a value.');
  await expect(seed).toHaveAccessibleDescription('Nonzero 32-bit integer Enter a value.');
  await seed.fill('1');
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status', { name: 'Simulation run status' })).toHaveText('Completed');

  const inspection = page.getByRole('region', { name: /Traffic inspection/ });
  await inspection.locator('summary').first().focus();
  await page.keyboard.press('Enter');
  const bucket = inspection.getByRole('slider', { name: /Inspect time bucket/ });
  await bucket.focus();
  await expect(bucket).toHaveCSS('outline-style', 'solid');
  const first = await bucket.getAttribute('aria-valuetext');
  await page.keyboard.press('ArrowRight');
  await expect(bucket).not.toHaveAttribute('aria-valuetext', first ?? '');
  await expect(bucket).toBeFocused();
  await inspection.getByText(/^Traffic data table/).focus();
  await page.keyboard.press('Enter');
  await expect(inspection.getByRole('table', { name: /Exact traffic counts/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('editing one invalid field preserves feedback for other invalid fields', async ({ page }) => {
  await page.goto('/');
  const seed = page.getByLabel('Random seed');
  const capacity = page.getByLabel('API capacity');
  await seed.fill('');
  await capacity.fill('');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(seed).toHaveAttribute('aria-invalid', 'true');
  await expect(capacity).toHaveAttribute('aria-invalid', 'true');
  await seed.fill('1');
  await expect(seed).not.toHaveAttribute('aria-invalid');
  await expect(capacity).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#simulation-apiCapacity-error')).toBeVisible();
});

test('editing a uniform minimum preserves an independently invalid maximum', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Starting preset').selectOption('stochastic');
  const min = page.getByLabel('API minimum duration');
  const max = page.getByLabel('API maximum duration');
  await max.fill('0');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(max).toHaveAttribute('aria-invalid', 'true');
  await min.fill('3');
  await expect(max).toHaveAttribute('aria-invalid', 'true');
  await max.fill('2');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(max).toHaveAttribute('aria-invalid', 'true');
  await min.fill('1');
  await expect(max).not.toHaveAttribute('aria-invalid');
});

test('arrival cohort errors are associated with the traffic controls', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Simulation horizon').fill('100001');
  await page.getByLabel('Arrival gap').fill('1');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  const traffic = page.getByRole('group', { name: 'Traffic arrivals' });
  await expect(page.getByRole('alert')).toContainText('Arrival cohort exceeds');
  await expect(traffic).toHaveAttribute('aria-describedby', 'simulation-arrival-error');
  await expect(page.locator('#simulation-arrival-error')).toContainText('Arrival cohort exceeds');
});

test('keyboard cancellation keeps focus on an enabled control', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Simulation horizon').fill('10000');
  await page.getByLabel('Arrival gap').fill('1');
  const start = page.getByRole('button', { name: 'Start simulation' });
  const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
  const reset = page.getByRole('button', { name: 'Reset' });
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(reset).toBeFocused();
  await expect(cancel).toBeEnabled();
  await page.keyboard.press('Shift+Tab');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(reset).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Run cancelled' })).toBeVisible();
  await expect(reset).toBeFocused();
  await expect(page.getByRole('status', { name: 'Simulation run status' })).toHaveText('Cancelled');
  const partial = page.getByRole('region', { name: 'Run cancelled' });
  await expect(partial.getByText(/This is a partial run/)).toBeVisible();
  await expect(partial.getByLabel('Run summary').getByText('Unfinished', { exact: true })).toBeVisible();
});

test('layout remains usable with 200% CSS zoom', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.evaluate(() => { document.body.style.zoom = '2'; });
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expect(page.getByText('Offered = completed + rejected + unfinished:')).toBeVisible();
});

for (const width of [320, 375, 390, 768, 1280, 1440, 1920]) {
  test(`usable layout and results at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.getByRole('button', { name: 'Start simulation' }).click();
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(page.locator('.additional-analysis')).toHaveJSProperty('open', true);
    const inspection = await page.getByRole('region', { name: 'Traffic inspection' }).boundingBox();
    const admissions = await page.getByRole('region', { name: 'Stage admissions' }).boundingBox();
    if (!inspection || !admissions) throw new Error('Missing analysis or inspection');
    expect(inspection.y).toBeGreaterThanOrEqual(admissions.y + admissions.height);
    const controls = await page.locator('.workbench > .runner').boundingBox();
    const results = await page.locator('.workbench-results').boundingBox();
    if (!controls || !results) throw new Error('Missing workbench panels');
    if (width >= 1350) {
      expect(results.x).toBeGreaterThanOrEqual(controls.x + controls.width);
      expect(Math.abs(results.y - controls.y)).toBeLessThan(2);
    } else {
      expect(results.y).toBeGreaterThanOrEqual(controls.y + controls.height);
    }
    expect(results.width).toBeGreaterThan(width * 0.5);
    await expect(page.getByLabel('Random seed')).toBeVisible();
    await page.getByRole('button', { name: 'Show field guidance' }).click();
    await expect(page.locator('#simulation-seed-hint')).toBeVisible();
    await page.getByRole('button', { name: 'Hide field guidance' }).click();
    await expect(page.getByText('Offered = completed + rejected + unfinished:')).toBeVisible();
    const size = await page.getByRole('button', { name: 'Start simulation' }).boundingBox();
    expect(size?.height).toBeGreaterThanOrEqual(40);
    await page.getByLabel('Random seed').focus();
    expect(await page.getByLabel('Random seed').evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
    await page.getByRole('button', { name: 'Hide configuration' }).click();
    await expect(page.getByLabel('Random seed')).toBeHidden();
    await page.getByRole('link', { name: 'Configure', exact: true }).click();
    await expect(page.getByLabel('Random seed')).toBeVisible();
  });
}

test('mobile navigation fits with wider font metrics', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/');
  await page.addStyleTag({ content: '* { font-family: Verdana, sans-serif !important; }' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  for (const link of await page.locator('.dashboard-nav a').all()) await expect(link).toBeVisible();
});

test('traffic chart exposes exact data and keyboard bucket inspection without moving focus', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Simulation horizon').fill('10');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(page.getByRole('img', { name: /Traffic over time/ })).toBeVisible();
  await page.getByLabel('Chart type').selectOption('counts');
  await expect(page.locator('g.traffic-offered .activity-cell').first()).toBeVisible();
  await expect(page.locator('g.traffic-completed .activity-cell').first()).toBeVisible();
  await page.locator('.traffic-inspection-disclosure > summary').click();
  const selector = page.getByRole('slider', { name: /Inspect time bucket/ });
  await selector.focus();
  await expect(selector).toHaveAttribute('aria-valuetext', /Offered 1, Completed 0, Rejected 0/);
  await page.keyboard.press('ArrowRight');
  await expect(selector).toHaveValue('1');
  await expect(selector).toBeFocused();
  await page.evaluate(() => { document.body.style.zoom = '2'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.evaluate(() => { document.body.style.zoom = ''; });
  await page.getByText('Traffic data table', { exact: false }).click();
  const table = page.getByRole('table', { name: /Exact traffic counts/ });
  await expect(table).toBeVisible();
  const rows = await table.locator('tbody tr').evaluateAll((items) => items.map((row) => [...row.querySelectorAll('td')].map((cell) => Number(cell.textContent.replaceAll(',', '')))));
  expect(rows.reduce((sum, row) => sum + row[0], 0)).toBe(4);
  expect(rows.reduce((sum, row) => sum + row[1], 0)).toBe(4);
  expect(rows.reduce((sum, row) => sum + row[2], 0)).toBe(0);
  await page.setViewportSize({ width: 320, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const plot = page.getByRole('img', { name: 'Traffic over time' });
  await plot.scrollIntoViewIfNeeded();
  const plotBounds = await plot.boundingBox();
  if (!plotBounds) throw new Error('Missing plot bounds');
  await page.mouse.move(plotBounds.x + plotBounds.width / 2, plotBounds.y + plotBounds.height / 2);
  const tooltip = page.locator('.activity-tooltip');
  await expect(tooltip).toBeVisible();
  const tooltipBounds = await tooltip.boundingBox();
  if (!tooltipBounds) throw new Error('Missing tooltip bounds');
  expect(tooltipBounds.x).toBeGreaterThanOrEqual(0);
  expect(tooltipBounds.x + tooltipBounds.width).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(table).not.toBeVisible();
  await page.getByLabel('Simulation horizon').fill('0');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByText('No traffic observations: the arrival window is empty.')).toBeVisible();
  await expect(page.getByText('No requests were offered; outcome percentages are unavailable.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Service utilization' }).getByText('Not available', { exact: true })).toHaveCount(2);
});

for (const scenario of [
  { name: 'baseline', gap: 100, apiCapacity: 2, apiDuration: 20, dbCapacity: 2, dbDuration: 10 },
  { name: 'congested', gap: 10, apiCapacity: 1, apiDuration: 30, dbCapacity: 1, dbDuration: 50 },
]) {
  test(`${scenario.name} chart and inspection reflect actual engine buckets`, async ({ page }) => {
    await page.goto('/');
    const fields = {
      'Random seed': '42', 'Simulation horizon': '10000', 'Arrival gap': String(scenario.gap),
      'API capacity': String(scenario.apiCapacity), 'API queue size': '20', 'API duration': String(scenario.apiDuration),
      'Database capacity': String(scenario.dbCapacity), 'Database queue size': '20', 'Database duration': String(scenario.dbDuration),
    };
    for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value);
    const config = {
      modelVersion: 2, seed: 42, arrival: { kind: 'fixed', horizonMs: 10000, gapMs: scenario.gap },
      api: { capacity: scenario.apiCapacity, queueCapacity: 20, duration: { kind: 'fixed', durationMs: scenario.apiDuration } },
      database: { capacity: scenario.dbCapacity, queueCapacity: 20, duration: { kind: 'fixed', durationMs: scenario.dbDuration } },
      limits: { maxDrainMs: 10000, maxProcessedEvents: 30000, maxScheduledEvents: 30000, maxPendingEvents: 2048, maxRequests: 10000 },
    };
    const directRun = () => page.evaluate(async (input) => (await import('/__test__/engine.js')).runScenario(input), config);
    const expected = await directRun();
    const source = expected.traffic.buckets;
    const displayed = source;
    expect(expected.status).toBe('complete');
    await page.getByRole('button', { name: 'Start simulation' }).click();
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    await page.getByLabel('Chart type').selectOption('rate');
    for (const key of ['offered', 'completed', 'rejected']) {
      const points = await page.locator(`g.traffic-${key} .activity-point`).evaluateAll((items) => items.map((point) => ({
        start: Number(point.getAttribute('data-start-ms')), end: Number(point.getAttribute('data-time-ms')),
        count: Number(point.getAttribute('data-count')), rate: Number(point.getAttribute('data-value')),
      })));
      expect(points.length).toBeGreaterThan(0);
      expect(points.length).toBeLessThanOrEqual(24);
      for (const point of points) {
        const count = source.filter((b) => b.startMs >= point.start && b.endMs <= point.end).reduce((n, b) => n + b[key], 0);
        expect(point.count).toBe(count);
        expect(point.rate).toBe(count * 1000 / (point.end - point.start));
      }
    }
    await page.getByLabel('Chart type').selectOption('counts');
    for (const key of ['offered', 'completed', 'rejected']) {
      const cells = await page.locator(`g.traffic-${key} .activity-cell`).evaluateAll(items => items.map(p => [Number(p.getAttribute('data-start-ms')), Number(p.getAttribute('data-end-ms')), Number(p.getAttribute('data-count'))]));
      expect(cells).toEqual(source.map(b => [b.startMs, b.endMs, b[key]]));
    }
    for (const key of ['offered', 'completed', 'rejected', 'unfinished']) {
      await expect(page.locator(`.result-card.${key} .result-value`)).toHaveText(expected[key].toLocaleString('en-US'));
    }
    const format = (value) => Number.isInteger(value) ? value.toLocaleString('en-US') : new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 }).format(value);
    const utilization = page.getByRole('region', { name: 'Service utilization' });
    await expect(utilization).toContainText(`${format(expected.api.utilization * 100)}%`);
    await expect(utilization).toContainText(`${format(expected.database.utilization * 100)}%`);
    await expect(page.locator('.additional-analysis')).toHaveJSProperty('open', true);
    const latency = page.getByRole('region', { name: 'Completed latency' });
    await expect(latency).toContainText(`${format(expected.latencyMs.mean)} ms`);
    const admissions = page.getByRole('region', { name: 'Stage admissions' });
    await expect(admissions).toContainText(`Accepted ${format(expected.api.accepted)} · Rejected ${format(expected.api.rejected)}`);
    await expect(admissions).toContainText(`Accepted ${format(expected.database.accepted)} · Rejected ${format(expected.database.rejected)}`);
    if (scenario.name === 'baseline') {
      expect(expected).toMatchObject({ offered: 100, completed: 100, rejected: 0, unfinished: 0, latencyMs: { mean: 30 } });
    }
    await page.locator('.traffic-inspection-disclosure > summary').click();
    const selector = page.getByRole('slider', { name: /Inspect time bucket/ });
    let index = 1;
    if (scenario.name === 'congested') {
      index = displayed.findIndex((bucket) => bucket.startMs < 10000 && bucket.endMs > 10000);
      expect(index).toBeGreaterThanOrEqual(0);
      await selector.focus();
      await page.keyboard.press('End');
      for (let i = displayed.length - 1; i > index; i--) await page.keyboard.press('ArrowLeft');
      await expect(page.locator('.activity-readout div:first-child')).toContainText('Crosses arrival horizon');
      await expect(selector).toHaveAttribute('aria-valuetext', /Crosses arrival horizon/);
    } else {
      const plot = page.getByRole('img', { name: 'Traffic over time' });
      await plot.scrollIntoViewIfNeeded();
      const bounds = await plot.boundingBox();
      if (!bounds) throw new Error('Missing plot bounds');
      const bucket = displayed[index];
      const x = ((bucket.startMs + bucket.endMs) / 2) / expected.traffic.endMs;
      await page.mouse.move(bounds.x + x * bounds.width, bounds.y + bounds.height / 2);
    }
    const selected = displayed[index];
    await expect(selector).toHaveValue(String(index));
    await expect(page.locator('.activity-readout div:first-child strong')).toHaveText(`[${selected.startMs.toLocaleString('en-US')}, ${selected.endMs.toLocaleString('en-US')}) ms`);
    const values = page.locator('.activity-readout div:not(:first-child) strong');
    await expect(values).toHaveText([selected.offered, selected.completed, selected.rejected].map((value) => value.toLocaleString('en-US')));
    await page.getByText('Traffic data table', { exact: false }).click();
    const sourceRows = page.getByRole('table', { name: /Exact traffic counts/ }).locator('tbody tr');
    await expect(sourceRows).toHaveCount(source.length);
    const sourceValues = await sourceRows.evaluateAll((items) => items.map((row) => [...row.querySelectorAll('td')].map((cell) => Number(cell.textContent.replaceAll(',', '')))));
    expect(sourceValues.reduce((sum, values) => sum + values[0], 0)).toBe(expected.offered);
    expect(sourceValues.reduce((sum, values) => sum + values[1], 0)).toBe(expected.completed);
    expect(sourceValues.reduce((sum, values) => sum + values[2], 0)).toBe(expected.rejected);
    await expect(page.locator('g.traffic-offered .activity-cell').first()).toBeVisible();
    await page.getByLabel('Show series').selectOption('completed');
    await expect(page.locator('g.traffic-offered .activity-cell')).toHaveCount(0);
    await expect(page.locator('g.traffic-completed .activity-cell').first()).toBeVisible();
    expect(await directRun()).toEqual(expected);
  });
}

test.describe('touch chart inspection', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('tapping the sparse chart exposes actual interval counts', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start simulation' }).click();
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    await page.getByLabel('Chart type').selectOption('counts');
    const plot = page.getByRole('img', { name: 'Traffic over time' });
    await plot.tap({ position: { x: 2, y: 30 } });
    await expect(page.locator('.activity-tooltip')).toBeVisible();
    await expect(page.locator('.activity-tooltip')).toContainText('[0, 1) ms');
    await expect(page.locator('.activity-tooltip')).toContainText('Offered 1');
    await plot.tap({ position: { x: 2, y: 30 } });
    await expect(page.locator('.activity-tooltip')).toHaveCount(0);
    await page.locator('.traffic-inspection-disclosure > summary').click();
    await expect(page.getByRole('slider', { name: /Inspect time bucket/ })).toHaveAttribute('aria-valuetext', /Offered 1, Completed 0, Rejected 0/);
  });
});

test('healthy rolling rates are flat, inspectable, and stable through resize and filtering', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/');
  for (const [label, value] of Object.entries({ 'Simulation horizon': '1000', 'Arrival gap': '20', 'API duration': '5', 'Database duration': '8' })) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(page.getByLabel('Chart type')).toHaveValue('rate');
  await expect(page.locator('.traffic-grid-vertical')).not.toHaveCount(0);
  await expect(page.locator('.traffic-resolution')).toHaveText('UP TO 200 MS / WINDOW');
  await expect(page.locator('.activity-axis-title')).toHaveText('REQUESTS / SECOND');
  const observations = () => page.locator('.activity-point').evaluateAll((items) => items.map((p) => [p.getAttribute('data-time-ms'), p.getAttribute('data-start-ms'), p.getAttribute('data-value'), p.getAttribute('data-count')]));
  const original = await observations();
  expect(original).toHaveLength(72);
  for (const [key, value] of [['offered', 50], ['completed', 50], ['rejected', 0]]) {
    const values = await page.locator(`g.traffic-${key} .activity-point`).evaluateAll((items) => items.map((p) => Number(p.getAttribute('data-value'))));
    expect(values).toEqual(Array(24).fill(value));
  }
  const offeredYs = await page.locator('g.traffic-offered circle').evaluateAll((items) => items.map((p) => p.getAttribute('cy')));
  expect(new Set(offeredYs).size).toBe(1);
  const scaleLabels = await page.locator('.activity-y-labels').textContent();
  await page.getByLabel('Show series').selectOption('completed');
  await expect(page.locator('g.traffic-offered')).toHaveCount(0);
  await expect(page.locator('g.traffic-completed .activity-point')).toHaveCount(24);
  expect(await page.locator('.activity-y-labels').textContent()).toBe(scaleLabels);
  await page.getByLabel('Show series').selectOption('all');
  const plot = page.getByRole('img', { name: 'Traffic over time' });
  await plot.scrollIntoViewIfNeeded();
  const plotBox = await plot.boundingBox();
  const firstPoint = await page.locator('g.traffic-offered circle').first().boundingBox();
  if (!plotBox || !firstPoint) throw new Error('Missing first rate point');
  expect(Math.abs(firstPoint.x + firstPoint.width / 2 - plotBox.x)).toBeLessThan(10);
  await expect(page.locator('.activity-time-label')).toContainText('FROM 200 MS');
  await page.mouse.move(plotBox.x + 5, firstPoint.y + firstPoint.height / 2);
  await expect(page.locator('.activity-tooltip')).toContainText('[0, 200) ms');
  await expect(page.locator('.activity-tooltip')).toContainText('10 requests');
  const lastPoint = await page.locator('g.traffic-offered circle').last().boundingBox();
  if (!lastPoint) throw new Error('Missing rate point bounds');
  await page.mouse.move(lastPoint.x + lastPoint.width / 2, lastPoint.y + lastPoint.height / 2);
  await expect(page.locator('.activity-tooltip')).toContainText('OBSERVED RATE WINDOW');
  await expect(page.locator('.activity-tooltip')).toContainText('[800, 1,000) ms');
  await expect(page.locator('.activity-tooltip')).toContainText('50 requests/s');
  await expect(page.locator('.activity-tooltip')).toContainText('10 requests');
  await page.mouse.move(0, 0);
  if (process.env.CAPTURE_RESULTS_REVIEW === '1') await page.locator('.workbench-results').screenshot({ path: '.vite/review-results/healthy-desktop.png' });
  await page.setViewportSize({ width: 320, height: 900 });
  await expect(page.getByLabel('Chart type')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(await observations()).toEqual(original);
  await expect(async () => {
    const point = await page.locator('g.traffic-offered circle').first().boundingBox();
    if (!point) throw new Error('Missing responsive marker');
    expect(Math.abs(point.width - point.height)).toBeLessThan(0.15);
  }).toPass();
  await page.locator('.traffic-inspection-disclosure > summary').click();
  const selector = page.getByRole('slider', { name: /Inspect rate window/ });
  await selector.focus();
  await expect(selector).toHaveAttribute('aria-valuetext', /Offered 50 requests\/s \(10 requests\)/);
  await page.keyboard.press('End');
  await expect(selector).toHaveValue('23');
  await expect(selector).toBeFocused();
  await expect(page.locator('.activity-rate-inspector')).toContainText('[800, 1,000) ms');
  await page.keyboard.press('ArrowLeft');
  await expect(selector).toHaveValue('22');
  await page.keyboard.press('Home');
  await expect(selector).toHaveValue('0');
  await page.keyboard.press('ArrowRight');
  await expect(selector).toHaveValue('1');
  await page.keyboard.press('Escape');
  await expect(page.locator('.activity-tooltip')).toHaveCount(0);
  await expect(selector).toBeFocused();
  // Source selection is independent and retains count units even in rate view.
  const sourceSelector = page.getByRole('slider', { name: /Inspect time bucket/ });
  await sourceSelector.focus();
  await page.keyboard.press('End');
  await expect(sourceSelector).toHaveValue('124');
  await expect(selector).toHaveValue('1');
  await expect(page.locator('.activity-tooltip')).toContainText('EXACT SOURCE BUCKET');
  await expect(page.locator('.activity-source-inspector')).toContainText('[992, 1,000) ms');
  await page.getByLabel('Chart type').selectOption('counts');
  await expect(page.locator('.activity-axis-title')).toHaveText('SOURCE BUCKET ACTIVITY');
  await expect(page.locator('g.traffic-offered .activity-cell')).toHaveCount(125);
  await expect(page.locator('.activity-point')).toHaveCount(0);
  await page.getByLabel('Chart type').selectOption('rate');
  await expect(selector).toHaveValue('1');
  expect(await observations()).toEqual(original);
  // At 400% CSS zoom a 1280px viewport exercises the supported 320px content width.
  await page.setViewportSize({ width: 1280, height: 1000 });
  for (const zoom of ['2', '4']) {
    await page.evaluate((value) => { document.body.style.zoom = value; }, zoom);
    const layout = await page.evaluate(() => ({
      width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
      overflow: [...document.querySelectorAll('body *')].filter((element) => element.getBoundingClientRect().right > document.documentElement.clientWidth + 1).slice(0, 12).map((element) => ({ tag: element.tagName, class: element.getAttribute('class'), right: element.getBoundingClientRect().right })),
      internal: [...document.querySelectorAll('body *')].filter((element) => element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1).slice(0, 15).map((element) => ({ tag: element.tagName, class: element.getAttribute('class'), width: element.clientWidth, scroll: element.scrollWidth })),
    }));
    expect(layout.scroll, `CSS zoom ${zoom}: ${JSON.stringify(layout)}`).toBeLessThanOrEqual(layout.width);
    expect(await observations()).toEqual(original);
  }
});

test('zoomed layout reflows with wider fallback fonts', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/');
  await page.addStyleTag({ content: '* { font-family: Verdana, sans-serif !important; }' });
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await page.evaluate(() => { document.body.style.zoom = '4'; });
  const layout = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth, stages: getComputedStyle(document.querySelector('.stages')).gridTemplateColumns, metrics: getComputedStyle(document.querySelector('.run-metrics')).gridTemplateColumns }));
  expect(layout.scroll, JSON.stringify(layout)).toBeLessThanOrEqual(layout.width);
  for (const selector of ['.stages', '.run-metrics']) {
    expect(await page.locator(selector).evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  }
});

test('Traffic surge drives real trends in the redesigned results panel', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  await page.getByLabel('Starting preset').selectOption('surge');
  await expect(page.getByLabel('Arrival distribution')).toHaveValue('phased');
  await expect(page.getByLabel('Simulation horizon')).toHaveValue('10000');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  const expected = await page.evaluate(async (config) => (await import('/__test__/engine.js')).runScenario(config), surgeConfig);
  expect(expected).toMatchObject({ offered: 340, completed: 232, rejected: 108, unfinished: 0 });
  await expect(page.getByText('Offered = completed + rejected + unfinished:')).toContainText('340 = 232 + 108 + 0');
  const observations = () => page.locator('.activity-point').evaluateAll((items) => items.map((p) => ({
    start: Number(p.getAttribute('data-start-ms')), end: Number(p.getAttribute('data-time-ms')),
    count: Number(p.getAttribute('data-count')), value: Number(p.getAttribute('data-value')),
  })));
  const original = await observations();
  for (const [key, minimumPeak] of [['offered', 90], ['completed', 39], ['rejected', 50]]) {
    const points = await page.locator(`g.traffic-${key} .activity-point`).evaluateAll((items) => items.map((p) => ({
      start: Number(p.getAttribute('data-start-ms')), end: Number(p.getAttribute('data-time-ms')),
      count: Number(p.getAttribute('data-count')), value: Number(p.getAttribute('data-value')),
    })));
    expect(points).toHaveLength(24);
    expect(Math.max(...points.map((p) => p.value))).toBeGreaterThan(minimumPeak);
    for (const p of points) {
      const count = expected.traffic.buckets.filter((b) => b.startMs >= p.start && b.endMs <= p.end).reduce((n, b) => n + b[key], 0);
      expect(p.count).toBe(count);
      expect(p.value).toBe(count * 1000 / (p.end - p.start));
    }
    if (key === 'rejected') expect(points.at(-1).value).toBe(0);
    else expect(points.at(-1).value).toBeLessThan(11);
  }
  const chart = await page.locator('.traffic-chart').boundingBox();
  const results = await page.locator('.workbench-results').boundingBox();
  const plot = await page.getByRole('img', { name: 'Traffic over time' }).boundingBox();
  const kpis = await page.locator('.results-overview').boundingBox();
  const support = await Promise.all(['System model', 'Service utilization', 'Request outcomes'].map((name) => page.getByRole('region', { name, exact: true }).boundingBox()));
  if (!chart || !results || !plot || !kpis || support.some((box) => !box)) throw new Error('Missing results layout');
  expect(chart.width / results.width).toBeGreaterThan(0.6);
  expect(chart.width / results.width).toBeLessThan(0.72);
  expect(plot.height).toBeGreaterThanOrEqual(250);
  expect(plot.height).toBeLessThanOrEqual(280);
  const title = await page.getByRole('heading', { name: 'Simulation Analytics' }).boundingBox();
  const status = await page.getByRole('heading', { name: 'Run completed' }).boundingBox();
  if (!title || !status) throw new Error('Missing results header');
  expect(Math.abs(title.y - status.y)).toBeLessThan(25);
  expect(kpis.height).toBeLessThan(125);
  for (const box of support) {
    expect(box.x).toBeGreaterThanOrEqual(chart.x + chart.width);
    expect(box.height).toBeLessThan(chart.height);
  }
  await expect(page.getByRole('region', { name: 'Stage admissions' })).toBeVisible();
  if (process.env.CAPTURE_RESULTS_REVIEW === '1') {
    await page.locator('.workbench-results').screenshot({ path: '.vite/review-results/surge-desktop.png' });
    await page.locator('.traffic-chart').screenshot({ path: '.vite/review-results/surge-activity.png' });
  }
  await page.setViewportSize({ width: 320, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(await observations()).toEqual(original);
  if (process.env.CAPTURE_RESULTS_REVIEW === '1') await page.locator('.workbench-results').screenshot({ path: '.vite/review-results/surge-mobile.png' });
  await page.getByLabel('Show series').selectOption('rejected');
  await expect(page.locator('g.traffic-offered')).toHaveCount(0);
  await expect(page.locator('g.traffic-rejected .activity-point')).toHaveCount(24);
  await page.getByLabel('Show series').selectOption('all');
  await page.locator('.traffic-inspection-disclosure > summary').click();
  const selector = page.getByRole('slider', { name: /Inspect rate window/ });
  await selector.focus(); await page.keyboard.press('End');
  await expect(selector).toBeFocused();
  await expect(selector).toHaveAttribute('aria-valuetext', /Rejected 0 requests\/s/);
  await page.getByLabel('Chart type').selectOption('counts');
  await page.getByText('Traffic data table', { exact: false }).click();
  const table = page.getByRole('table', { name: /Exact traffic counts/ });
  const totals = await table.locator('tbody tr').evaluateAll((rows) => rows.reduce((sum, row) => [...row.querySelectorAll('td')].map((td, i) => sum[i] + Number(td.textContent.replaceAll(',', ''))), [0, 0, 0]));
  expect(totals).toEqual([340, 232, 108]);
  await page.getByLabel('Chart type').selectOption('rate');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  expect(await observations()).toEqual(original);
  await page.getByText('Submitted configuration', { exact: true }).click();
  await expect(page.locator('.submitted-config')).toContainText('Phased fixed traffic');
  await page.getByLabel('Simulation horizon').fill('4');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('alert')).toContainText('Traffic surge needs at least 5 ms');
  await page.getByLabel('Arrival distribution').selectOption('fixed');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.getByLabel('Simulation horizon')).toHaveValue('10000');
  await expect(page.getByLabel('Starting preset')).toHaveValue('surge');
});

test('desktop chart choices keep the primary dashboard balanced', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  await page.getByLabel('Starting preset').selectOption('surge');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  const dimensions = [];
  for (const view of ['rate', 'bars', 'counts', 'pie']) {
    await page.getByLabel('Chart type').selectOption(view);
    const chart = await page.locator('.traffic-chart').boundingBox();
    const outcomes = await page.locator('.results-supporting .outcomes-card').boundingBox();
    if (!chart || !outcomes) throw new Error('Missing dashboard cards');
    if (view === 'rate' || view === 'bars') {
      const plot = await page.locator('.activity-plot').boundingBox();
      const legend = await page.locator('.activity-legend').boundingBox();
      if (!plot || !legend) throw new Error('Missing plot or legend');
      expect(plot.height).toBeGreaterThanOrEqual(250);
      expect(plot.y + plot.height).toBeLessThanOrEqual(chart.y + chart.height);
      expect(legend.y + legend.height).toBeLessThanOrEqual(chart.y + chart.height);
      expect(chart.height).toBeLessThan(565);
      expect(chart.height).toBeGreaterThan(530);
    }
    dimensions.push({ view, chart, outcomes });
  }
  const heights = dimensions.map(({ chart }) => chart.height);
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(24);
  for (const { chart, outcomes } of dimensions) {
    expect(Math.abs(chart.y + chart.height - outcomes.y - outcomes.height)).toBeLessThan(24);
  }
  const title = await page.getByRole('heading', { name: 'Simulation Analytics' }).boundingBox();
  const subtitle = await page.getByText('Event-derived results from your browser-side simulation.').boundingBox();
  const status = await page.getByRole('heading', { name: 'Run completed' }).boundingBox();
  const version = await page.locator('.result-heading-status .result-version').boundingBox();
  if (!title || !subtitle || !status || !version) throw new Error('Missing results header');
  expect(Math.abs(subtitle.x - title.x)).toBeLessThan(3);
  expect(subtitle.y).toBeGreaterThanOrEqual(title.y + title.height - 2);
  expect(Math.abs(status.y - version.y)).toBeLessThan(12);
  expect(version.x).toBeGreaterThan(status.x + status.width);
});

test('sparse rates use markers and stochastic rates retain actual variation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await page.getByLabel('Chart type').selectOption('rate');
  await expect(page.locator('.traffic-guidance')).toContainText('Sparse observations');
  await expect(page.locator('.activity-trace')).toHaveCount(0);
  await expect(page.locator('g.traffic-offered .activity-point')).not.toHaveCount(0);
  expect(await page.locator('g.traffic-rejected .activity-point').evaluateAll((items) => items.every((p) => Number(p.getAttribute('data-value')) === 0))).toBe(true);
  await page.getByLabel('Starting preset').selectOption('stochastic');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  const values = await page.locator('g.traffic-offered .activity-point').evaluateAll((items) => items.map((p) => p.getAttribute('data-value')));
  expect(new Set(values).size).toBeGreaterThan(1);
});

test.describe('rate trend touch inspection', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('touch exposes a full rate window and dismisses without blocking page scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start simulation' }).click();
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    await page.getByLabel('Chart type').selectOption('rate');
    const plot = page.getByRole('img', { name: 'Traffic over time' });
    await plot.tap({ position: { x: 15, y: 30 } });
    await expect(page.locator('.activity-tooltip')).toContainText('OBSERVED RATE WINDOW');
    await expect(page.locator('.activity-tooltip')).toContainText('requests/s');
    expect(await plot.evaluate((element) => getComputedStyle(element).touchAction)).toBe('pan-y');
    await plot.tap({ position: { x: 15, y: 30 } });
    await expect(page.locator('.activity-tooltip')).toHaveCount(0);
  });
});
test('results follow the submitted configuration and Reset restores the selected preset', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  const warning = page.getByText('Previous run — configuration has changed.');
  await expect(warning).toHaveCount(0);
  const seed = page.getByLabel('Random seed');
  await seed.fill('01');
  await expect(warning).toHaveCount(0);
  await seed.fill('');
  await expect(warning).toBeVisible();
  await seed.fill('2');
  await expect(warning).toBeVisible();
  await seed.fill('1');
  await expect(warning).toHaveCount(0);
  await seed.fill('2');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(warning).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Run completed' }).locator('.result-metadata')).toContainText('Seed 2');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByLabel('Random seed')).toHaveValue('1');
  await expect(page.getByRole('heading', { name: 'Your analysis starts here' })).toBeVisible();
});

test('activity comparison: fixed, overload and surge', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/');
  for (const [label, value] of Object.entries({ 'Simulation horizon': '1000', 'Arrival gap': '20', 'API duration': '5', 'Database duration': '8' })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(page.getByLabel('Chart type')).toHaveValue('rate');
  await page.getByLabel('Chart type').selectOption('counts');
  await expect(page.locator('g.traffic-rejected .activity-cell[data-count="0"]')).toHaveCount(125);
  if (process.env.CAPTURE_ACTIVITY_REVIEW === '1') await page.locator('.traffic-chart').screenshot({ path: '.vite/activity-review/fixed.png' });
  await page.setViewportSize({ width: 320, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  if (process.env.CAPTURE_ACTIVITY_REVIEW === '1') await page.locator('.traffic-chart').screenshot({ path: '.vite/activity-review/fixed-mobile.png' });
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.getByLabel('Arrival gap', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  expect(await page.locator('g.traffic-rejected .activity-cell').evaluateAll(items => items.some(p => Number(p.getAttribute('data-count')) > 0))).toBe(true);
  if (process.env.CAPTURE_ACTIVITY_REVIEW === '1') await page.locator('.traffic-chart').screenshot({ path: '.vite/activity-review/overload.png' });
  await page.getByLabel('Chart type').selectOption('rate');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(page.getByLabel('Chart type')).toHaveValue('rate');
  await page.reload();
  await page.getByLabel('Starting preset').selectOption('surge');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(page.getByLabel('Chart type')).toHaveValue('rate');
  if (process.env.CAPTURE_ACTIVITY_REVIEW === '1') await page.locator('.traffic-chart').screenshot({ path: '.vite/activity-review/surge.png' });
});

test('chart types show actual counts and outcomes across layouts', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/');
  for (const [label, value] of Object.entries({ 'Simulation horizon': '1000', 'Arrival gap': '20', 'API duration': '5', 'Database duration': '8' })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  const selector = page.getByLabel('Chart type');
  await expect(selector).toHaveValue('rate');
  await selector.selectOption('counts');
  if (process.env.CAPTURE_CHART_REVIEW === '1') await page.locator('.workbench-results').screenshot({ path: '.vite/chart-review/desktop.png' });
  if (process.env.CAPTURE_CHART_REVIEW === '1') await page.locator('.traffic-chart').screenshot({ path: '.vite/chart-review/fixed-heatmap.png' });
  await page.setViewportSize({ width: 320, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  if (process.env.CAPTURE_CHART_REVIEW === '1') await page.locator('.workbench-results').screenshot({ path: '.vite/chart-review/mobile.png' });
  await page.setViewportSize({ width: 1920, height: 1000 });
  await selector.focus();
  await page.keyboard.press('Home');
  await expect(selector).toHaveValue('rate');
  await page.keyboard.press('End');
  await expect(selector).toHaveValue('pie');
  await expect(selector).toBeFocused();
  await expect(page.locator('.activity-pie .outcome-list')).toContainText('50');
  await expect(page.locator('.activity-pie .donut-segment')).toHaveCount(1);
  await expect(page.locator('.results-supporting .donut-wrap')).toBeHidden();
  await expect(page.getByLabel('Show series')).toHaveCount(0);
  if (process.env.CAPTURE_CHART_REVIEW === '1') await page.locator('.traffic-chart').screenshot({ path: '.vite/chart-review/fixed-pie.png' });
  await page.getByLabel('Arrival gap', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(selector).toHaveValue('pie');
  await selector.selectOption('bars');
  const direct = await page.evaluate(async () => {
    const cfg = {modelVersion:2,seed:1,arrival:{kind:'fixed',horizonMs:1000,gapMs:1},api:{capacity:1,queueCapacity:1,duration:{kind:'fixed',durationMs:5}},database:{capacity:1,queueCapacity:1,duration:{kind:'fixed',durationMs:8}},limits:{maxDrainMs:10000,maxProcessedEvents:30000,maxScheduledEvents:30000,maxPendingEvents:2048,maxRequests:10000}};
    return (await import('/__test__/engine.js')).runScenario(cfg);
  });
  for (const key of ['offered','completed','rejected']) {
    const counts = await page.locator(`g.traffic-${key} .activity-bar`).evaluateAll(items => items.map(p => Number(p.getAttribute('data-count'))));
    expect(counts).toEqual(direct.traffic.buckets.map(b => b[key]));
  }
  if (process.env.CAPTURE_CHART_REVIEW === '1') await page.locator('.traffic-chart').screenshot({ path: '.vite/chart-review/overload-bars.png' });
  await selector.selectOption('rate');
  await page.getByLabel('Starting preset').selectOption('surge');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(selector).toHaveValue('rate');
  await expect(page.locator('.activity-time-label')).toContainText('FROM');
  if (process.env.CAPTURE_CHART_REVIEW === '1') await page.locator('.traffic-chart').screenshot({ path: '.vite/chart-review/surge-rate.png' });
  await page.getByLabel('Starting preset').selectOption('fixed');
  await page.getByLabel('Simulation horizon').fill('0');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await selector.selectOption('pie');
  await expect(page.locator('.activity-pie')).toContainText('No requests were offered');
  await expect(page.locator('.activity-pie .donut-segment')).toHaveCount(0);
});

test('heatmap readout stays clear of buckets and donut labels fit inside the ring', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  for (const [label, value] of Object.entries({ 'Simulation horizon': '1000', 'Arrival gap': '20', 'API duration': '5', 'Database duration': '8' })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await page.getByLabel('Chart type').selectOption('counts');
  for (const [font, width] of [['default', 1920], ['default', 320], ['Verdana', 1920], ['Verdana', 320]]) {
    if (font === 'Verdana' && width === 1920) await page.addStyleTag({ content: '* { font-family: Verdana, sans-serif !important; }' });
    await page.setViewportSize({ width, height: 1080 });
    const plot = page.getByRole('img', { name: 'Traffic over time' });
    await plot.scrollIntoViewIfNeeded();
    const bounds = await plot.boundingBox();
    if (!bounds) throw new Error('Missing heatmap');
    const cardBefore = await page.locator('.traffic-chart').boundingBox();
    await expect(page.locator('.activity-bucket-summary')).toBeEmpty();
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    const tooltip = page.locator('.activity-tooltip');
    await expect(tooltip).toBeVisible();
    const readout = await tooltip.boundingBox();
    if (!readout) throw new Error('Missing source bucket readout');
    expect(readout.y + readout.height).toBeLessThanOrEqual(bounds.y);
    expect(readout.x).toBeGreaterThanOrEqual(0);
    expect(readout.x + readout.width).toBeLessThanOrEqual(width);
    const after = await plot.boundingBox();
    const cardAfter = await page.locator('.traffic-chart').boundingBox();
    expect(after.y).toBe(bounds.y);
    expect(cardAfter.height).toBe(cardBefore.height);
    if (width === 1920) {
      const legend = await page.locator('.activity-legend').boundingBox();
      const reserved = await page.locator('.activity-bucket-summary').boundingBox();
      expect(readout.x).toBeGreaterThanOrEqual(legend.x + legend.width + 24);
      expect(readout.width).toBeLessThan(reserved.width - 24);
    }
    for (const name of ['Chart type', 'Show series']) {
      const control = await page.getByLabel(name).boundingBox();
      expect(readout.y >= control.y + control.height || readout.y + readout.height <= control.y || readout.x >= control.x + control.width || readout.x + readout.width <= control.x).toBe(true);
    }
    await expect(tooltip).toContainText('EXACT SOURCE BUCKET');
    const interval = await tooltip.locator('strong').first().textContent();
    const bucketIndex = Number(await page.locator('.activity-source-inspector input[type="range"]').inputValue());
    const source = page.locator('g.traffic-offered .activity-cell').nth(bucketIndex);
    const start = Number(await source.getAttribute('data-start-ms'));
    const end = Number(await source.getAttribute('data-end-ms'));
    expect(interval).toBe(`[${start.toLocaleString('en-US')}, ${end.toLocaleString('en-US')}) ms`);
    for (const label of ['Offered', 'Completed', 'Rejected']) {
      const count = await tooltip.locator('span').filter({ hasText: label }).locator('b').textContent();
      const exact = Number(await page.locator(`g.traffic-${label.toLowerCase()} .activity-cell`).nth(bucketIndex).getAttribute('data-count'));
      expect(count).toBe(exact.toLocaleString('en-US'));
    }
    await page.mouse.move(bounds.x + bounds.width * .8, bounds.y + bounds.height / 2);
    await expect(tooltip.locator('strong').first()).not.toHaveText(interval);
    expect((await plot.boundingBox()).y).toBe(bounds.y);
    expect((await page.locator('.traffic-chart').boundingBox()).height).toBe(cardBefore.height);
    if (process.env.CAPTURE_FOCUS_REVIEW === '1') await page.locator('.traffic-chart').screenshot({ path: `.vite/focus-review/heatmap-${width}.png` });
    const donut = page.locator('.results-supporting .donut-wrap');
    await page.mouse.move(0, 0);
    await donut.scrollIntoViewIfNeeded();
    const fits = await donut.evaluate((element) => {
      const svg = element.querySelector('svg').getBoundingClientRect();
      const ring = element.querySelector('.donut-track');
      const radius = (42 - parseFloat(getComputedStyle(ring).strokeWidth) / 2) * svg.width / 112;
      const cx = svg.x + svg.width / 2, cy = svg.y + svg.height / 2;
      return [...element.querySelectorAll('.donut-total strong, .donut-total span')].every((item) => {
        const box = item.getBoundingClientRect();
        return [[box.left, box.top], [box.right, box.top], [box.left, box.bottom], [box.right, box.bottom]].every(([x, y]) => Math.hypot(x - cx, y - cy) <= radius);
      });
    });
    expect(fits).toBe(true);
    await expect(donut).toContainText('50');
    await expect(donut).toContainText('OFFERED');
    if (process.env.CAPTURE_FOCUS_REVIEW === '1') await page.locator('.results-supporting .outcomes-card').screenshot({ path: `.vite/focus-review/donut-${width}.png` });
  }
});

test('expanded analysis remains useful, collapsible, and responsive', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  for (const [label, value] of Object.entries({ 'Simulation horizon': '1000', 'Arrival gap': '20', 'API duration': '5', 'Database duration': '8' })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  const details = page.locator('.additional-analysis');
  await expect(details).toHaveJSProperty('open', true);
  await expect(page.getByRole('region', { name: 'Completed latency' })).toContainText('13 ms');
  await expect(page.getByRole('region', { name: 'Queue depth' })).toContainText('Queue places: 1');
  await expect(page.getByRole('region', { name: 'Stage admissions' })).toContainText('50 attempts');
  const plot = await page.locator('.traffic-chart').boundingBox();
  const support = await page.locator('.results-supporting').boundingBox();
  if (!plot || !support) throw new Error('Missing results layout');
  expect(plot.height).toBeGreaterThanOrEqual(500);
  expect(Math.abs((plot.y + plot.height) - (support.y + support.height))).toBeLessThan(2);
  if (process.env.CAPTURE_REFINEMENT === '1') {
    await page.locator('.workbench-results').screenshot({ path: '.vite/refinement/fixed-desktop.png' });
    await details.screenshot({ path: '.vite/refinement/additional-analysis.png' });
  }
  const summary = details.locator('summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(details).toHaveJSProperty('open', false);
  await expect(summary).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(details).toHaveJSProperty('open', true);
  await expect(summary).toBeFocused();
  await page.setViewportSize({ width: 320, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  if (process.env.CAPTURE_REFINEMENT === '1') await page.locator('.workbench-results').screenshot({ path: '.vite/refinement/mobile.png' });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await summary.click();
  await expect(details).toHaveJSProperty('open', false);
  await page.getByLabel('Starting preset').selectOption('surge');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(details).toHaveJSProperty('open', true);
  await expect(page.getByRole('region', { name: 'Stage admissions' })).toContainText('108');
  if (process.env.CAPTURE_REFINEMENT === '1') await page.locator('.workbench-results').screenshot({ path: '.vite/refinement/surge-desktop.png' });
});

import { expect, test } from '@playwright/test';

for (const base of ['/', '/chaoslab/']) {
  test(`production runner completes and cancels with a native Worker at ${base}`, async ({ page }) => {
    const failures = [];
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('response', (response) => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`); });
    await page.goto(base);
    await expect(page.getByRole('heading', { name: 'Simulation configuration' })).toBeVisible();
    await page.getByLabel('Starting preset').selectOption('stochastic');
    await page.getByLabel('Starting preset').selectOption('fixed');
    await page.getByLabel('Simulation horizon').fill('10');
    const worker = page.waitForEvent('worker');
    await page.getByRole('button', { name: 'Start simulation' }).click();
    await worker;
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
    await expect(page.getByRole('status')).toHaveText(/Starting|Running/);
    await cancel.click();
    await expect(page.getByRole('heading', { name: 'Run cancelled' })).toBeVisible();
    expect(await page.getByRole('heading', { name: 'Run cancelled' }).evaluate((element) => getComputedStyle(element).color)).not.toBe(completeColor);
    await expect(page.getByRole('status')).toHaveText('Cancelled');
    await expect(page.getByText('This is a partial run.', { exact: false })).toBeVisible();
    await expect(page.getByText('Cancelled by visitor', { exact: false })).toBeVisible();
    await expect(page.getByText('Partial observations only.', { exact: false })).toBeVisible();
    expect(failures).toEqual([]);
  });
}

test('stochastic preset runs and reports its submitted configuration', async ({ page }) => {
  await page.goto('/');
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
          worker.postMessage({ protocolVersion: 1, runId: 1, type: 'start', engineVersion: 'm2.1.0', config });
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
  await expect(page.getByRole('status')).toHaveText('Failed');
  await expect(page.getByRole('alert')).toContainText('Simulation worker failed');
  await page.unroute('**/assets/simulation.worker-*.js');
  await page.getByRole('button', { name: 'Start simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Completed');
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
  await expect(page.locator('.activity-trace.traffic-offered')).toHaveCount(1);
  await expect(page.locator('.activity-trace.traffic-completed')).toHaveCount(1);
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
    for (const key of ['offered', 'completed', 'rejected', 'unfinished']) {
      await expect(page.locator(`.result-card.${key} .result-value`)).toHaveText(expected[key].toLocaleString('en-US'));
    }
    const format = (value) => Number.isInteger(value) ? value.toLocaleString('en-US') : new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 }).format(value);
    const utilization = page.getByRole('region', { name: 'Service utilization' });
    await expect(utilization).toContainText(`${format(expected.api.utilization * 100)}%`);
    await expect(utilization).toContainText(`${format(expected.database.utilization * 100)}%`);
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
    await expect(page.locator('.activity-trace.traffic-offered')).toHaveCount(1);
    await page.getByLabel('Show series').selectOption('completed');
    await expect(page.locator('.activity-trace.traffic-offered')).toHaveCount(0);
    await expect(page.locator('.activity-trace.traffic-completed')).toHaveCount(1);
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
  await expect(page.locator('.result-caption').first()).toContainText('2');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByLabel('Random seed')).toHaveValue('1');
  await expect(page.getByRole('heading', { name: 'Your analysis starts here' })).toBeVisible();
});

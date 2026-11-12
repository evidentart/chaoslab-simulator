import { expect, test } from '@playwright/test';

for (const base of ['/', '/chaoslab/']) {
  test(`production runner completes and cancels with a native Worker at ${base}`, async ({ page }) => {
    const failures = [];
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('response', (response) => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`); });
    await page.goto(base);
    await expect(page.getByRole('heading', { name: 'Run the baseline model' })).toBeVisible();
    await page.getByLabel('Starting preset').selectOption('stochastic');
    await page.getByLabel('Starting preset').selectOption('fixed');
    await page.getByLabel('Simulation horizon').fill('10');
    const worker = page.waitForEvent('worker');
    await page.getByRole('button', { name: 'Start simulation' }).click();
    await worker;
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    await expect(page.getByText('Offered = completed + rejected + unfinished:')).toContainText('4 =');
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
    await expect(page.getByRole('status')).toHaveText('Cancelled');
    await expect(page.getByText('This is a partial run.', { exact: false })).toBeVisible();
    await expect(page.getByText('Cancelled by visitor', { exact: false })).toBeVisible();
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
          worker.postMessage({ protocolVersion: 1, runId: 1, type: 'start', engineVersion: 'm2.0.0', config });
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

for (const width of [320, 375, 768, 1440]) {
  test(`usable layout and results at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start simulation' }).click();
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(page.getByLabel('Random seed')).toBeVisible();
    await expect(page.getByText('Offered = completed + rejected + unfinished:')).toBeVisible();
    const size = await page.getByRole('button', { name: 'Start simulation' }).boundingBox();
    expect(size?.height).toBeGreaterThanOrEqual(40);
    await page.getByLabel('Random seed').focus();
    expect(await page.getByLabel('Random seed').evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
  });
}

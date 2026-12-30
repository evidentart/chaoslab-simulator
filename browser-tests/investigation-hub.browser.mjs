import { expect, test } from '@playwright/test';

for (const base of ['/', '/chaoslab-simulator/']) {
  test(`recommended path, focus, and sandbox state at ${base}`, async ({ page }) => {
    await page.addInitScript(() => {
      window.startedRuns = 0;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.type === 'start') window.startedRuns++;
        return post.call(this, message, ...args);
      };
    });
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(base);
    const button = (name) => page.getByRole('button', { name, exact: true });
    await page.getByLabel('Random seed', { exact: true }).fill('73');
    await button('Start simulation').click();
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    await button('Explore investigations').press('Enter');
    await expect(page.getByRole('heading', { name: 'Investigations', exact: true })).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Recommended path' })).toBeVisible();
    const cards = page.locator('.investigation-cards > li');
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(0)).toContainText('unavailable database');
    await expect(cards.nth(1)).toContainText('full database queue');
    await expect(cards.nth(2)).toContainText('API queue wait');
    expect(await page.evaluate(() => window.startedRuns)).toBe(1);
    await button('Start investigation: Database outage').click();
    await button('Return to investigations').click();
    await expect(button('Start investigation: Database outage')).toBeFocused();
    await button('Start investigation: Database saturation').click();
    await button('Return to investigations').click();
    await expect(button('Start investigation: Database saturation')).toBeFocused();
    await button('Start investigation: Slow requests').click();
    await button('Return to investigations').click();
    await expect(button('Start investigation: Slow requests')).toBeFocused();
    expect(await page.evaluate(() => window.startedRuns)).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await button('Return to simulator').click();
    await expect(button('Explore investigations')).toBeFocused();
    await expect(page.getByLabel('Random seed', { exact: true })).toHaveValue('73');
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Simulation navigation' }).getByRole('button', { name: 'Investigations' });
    await nav.click();
    await button('Return to simulator').click();
    await expect(nav).toBeFocused();
  });
}

test('blocks both hub entry controls during a sandbox run and pending file read', async ({ page }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...args) {
      if (message.type === 'start') return;
      return post.call(this, message, ...args);
    };
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
      if (this.name === 'pending.json') return new Promise((resolve) => { window.finishRead = () => read.call(this).then(resolve); });
      return read.call(this);
    };
  });
  await page.goto('/');
  const entry = page.getByRole('button', { name: 'Explore investigations', exact: true });
  const nav = page.getByRole('navigation', { name: 'Simulation navigation' }).getByRole('button', { name: 'Investigations' });
  await page.getByRole('button', { name: 'Start simulation', exact: true }).click();
  await expect(entry).toBeDisabled();
  await expect(nav).toBeDisabled();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(entry).toBeEnabled();
  const config = {
    modelVersion: 1, seed: 9, arrival: { horizonMs: 20, gapMs: 1 },
    api: { capacity: 1, queueCapacity: 2, durationMs: 1 },
    database: { capacity: 1, queueCapacity: 2, durationMs: 1 },
    limits: { maxDrainMs: 10, maxProcessedEvents: 100, maxScheduledEvents: 100, maxPendingEvents: 10, maxRequests: 20 },
  };
  await page.locator('input[type=file]').setInputFiles({
    name: 'pending.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ formatVersion: 1, engineVersion: 'm3.0.0', config })),
  });
  await expect(entry).toBeDisabled();
  await expect(nav).toBeDisabled();
  await page.evaluate(() => window.finishRead());
  await expect(page.getByRole('region', { name: 'Imported configuration' })).toBeVisible();
  await expect(entry).toBeEnabled();
  await expect(nav).toBeEnabled();
});

test('hub remains navigable at narrow width with forced colors and zoom', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 900 });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Explore investigations' }).click();
  await page.locator('body').evaluate((body) => { body.style.zoom = '2'; });
  await page.getByRole('button', { name: 'Start investigation: Slow requests' }).focus();
  await expect(page.getByRole('button', { name: 'Start investigation: Slow requests' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('hub and surrounding content reflow at 320px with 200% CSS zoom', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/chaoslab-simulator/');
  await page.getByRole('button', { name: 'Explore investigations' }).click();
  await page.locator('body').evaluate((body) => { body.style.zoom = '2'; });
  for (const name of ['Database outage', 'Database saturation', 'Slow requests']) {
    const start = page.getByRole('button', { name: `Start investigation: ${name}` });
    await start.focus();
    await expect(start).toBeFocused();
    await expect(start).toBeInViewport();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

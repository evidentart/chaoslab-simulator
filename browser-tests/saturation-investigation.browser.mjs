import { expect, test } from '@playwright/test';

for (const base of ['/', '/chaoslab-simulator/']) {
  test(`diagnoses queue saturation and compares a larger queue at ${base}`, async ({ page }) => {
    await page.addInitScript(() => {
      const post = Worker.prototype.postMessage;
      window.saturationRuns = [];
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.type === 'start') {
          const run = { config: message.config };
          window.saturationRuns.push(run);
          this.addEventListener('message', ({ data }) => {
            if (data.type === 'finished') run.result = data.result;
          });
        }
        return post.call(this, message, ...args);
      };
    });
    await page.setViewportSize({ width: 320, height: 850 });
    await page.goto(base);
    const button = (name) => page.getByRole('button', { name, exact: true });
    const seed = page.getByLabel('Random seed', { exact: true });
    await seed.fill('73');
    await button('Start simulation').click();
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();

    const entry = button('Explore investigations');
    await entry.press('Enter');
    await button('Start investigation: Database saturation').press('Enter');
    await expect(page.getByRole('heading', { name: 'Why are requests failing when every service is up?' })).toBeFocused();
    expect(await page.evaluate(() => window.saturationRuns.length)).toBe(1);
    await expect(button('Run incident')).toBeEnabled();
    await button('Run incident').press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'Incident complete' })).toBeFocused();
    await expect(page.getByText('Database rejections.', { exact: true })).toHaveCount(0);
    await page.locator('.investigation .traffic-inspection-disclosure > summary').click();
    const bucket = page.getByRole('slider', { name: /Inspect time bucket/ });
    await bucket.fill('48');
    await expect(bucket).toHaveAttribute('aria-valuetext', /3,072, 3,136.*Offered 4, Completed 2, Rejected 2/);

    await button('Reveal service evidence').press('Enter');
    await expect(page.getByRole('heading', { name: 'Follow the request path' })).toBeFocused();
    await expect(page.getByText(/60 because the queue was full and 0/)).toBeVisible();
    await page.getByRole('radio', { name: 'The database became unavailable' }).check();
    await expect(page.getByRole('status').filter({ hasText: /recorded zero unavailable admissions/ })).toBeVisible();
    await page.getByRole('radio', { name: 'The database queue filled' }).check();
    await expect(button('Increase the database queue')).toBeDisabled();
    await page.getByRole('radio', { name: 'Reduce rejections and increase completed-request latency' }).check();
    await button('Increase the database queue').press('Enter');
    const table = page.getByRole('table', { name: /Request outcomes through drain and database pressure/ });
    await expect(table).toBeVisible();
    for (const [label, values] of [
      ['Completed', ['132', '140']], ['Completed share', ['68.75%', '72.92%']], ['Rejected', ['60', '52']],
      ['Database peak waiting', ['4', '12']], ['Database mean queue length', ['1.375', '4.375']],
      ['Database utilization', ['68.75%', '72.92%']], ['Mean database wait for requests that started', ['64 ms', '192 ms']],
      ['Mean end-to-end latency for completed requests', ['104 ms', '232 ms']],
      ['First bucket with rejections', ['[2,176, 2,240) ms', '[2,432, 2,496) ms']],
    ]) {
      await expect(table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: label, exact: true }) }).getByRole('cell')).toHaveText(values);
    }
    await expect(page.getByText(/incident recorded 64 offered, 32 completed, and 32 rejected.*replay recorded 64 offered, 32 completed, and 32 rejected/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

    const runs = await page.evaluate(async () => {
      const { runScenario } = await import('/__test__/engine.js');
      return window.saturationRuns.slice(1).map(({ config, result }) => ({ config, result, direct: runScenario(config) }));
    });
    expect(runs).toHaveLength(2);
    const [incident, replay] = runs;
    expect(replay.config).toEqual({ ...incident.config, database: { ...incident.config.database, queueCapacity: 12 } });
    for (const { result, direct } of runs) expect(result).toEqual(direct);

    await button('Next investigation: Slow requests').click();
    await expect(button('Start investigation: Slow requests')).toBeFocused();
    await button('Start investigation: Database saturation').click();
    await button('Return to simulator').click();
    await expect(entry).toBeFocused();
    await expect(seed).toHaveValue('73');
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    await entry.click();
    await button('Start investigation: Database outage').click();
    await expect(page.getByRole('heading', { name: 'Why did successful API requests drop?' })).toBeFocused();
    await expect(button('Run incident')).toBeEnabled();
    await expect(table).toHaveCount(0);
  });
}

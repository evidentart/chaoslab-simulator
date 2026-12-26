import { expect, test } from '@playwright/test';

for (const base of ['/', '/chaoslab-simulator/']) {
  test(`diagnoses API wait despite full completion at ${base}`, async ({ page }) => {
    await page.addInitScript(() => {
      const post = Worker.prototype.postMessage;
      window.latencyRuns = [];
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.type === 'start') {
          const run = { config: message.config };
          window.latencyRuns.push(run);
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
    await button('Start investigation: Slow requests').press('Enter');
    await expect(page.getByRole('heading', { name: 'Why are requests slow when none are failing?' })).toBeFocused();
    expect(await page.evaluate(() => window.latencyRuns.length)).toBe(1);
    await expect(button('Run incident')).toBeEnabled();
    await button('Run incident').press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'Incident complete' })).toBeFocused();
    await expect(page.getByText('72 of 72 requests completed.', { exact: true })).toBeVisible();
    await expect(page.getByText(/Mean latency was 200.667 ms and maximum latency was 576 ms/)).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Chart type' })).toHaveValue('bars');
    const evidence = page.getByRole('table', { name: 'Where requests spent time' });
    await expect(evidence).toHaveCount(0);
    await button('Reveal service evidence').press('Enter');
    await expect(page.getByRole('heading', { name: 'Follow the request path' })).toBeFocused();
    await expect(evidence.getByRole('row').filter({ hasText: 'Peak waiting / queue capacity' }).getByRole('cell')).toHaveText(['11 / 16', '0 / 4']);
    await page.getByRole('radio', { name: 'Requests waited for a database slot' }).check();
    await expect(page.getByRole('status').filter({ hasText: /Mean database queue wait was zero/ })).toBeVisible();
    await page.getByRole('radio', { name: 'Requests waited for an API slot' }).check();
    await expect(button('Add an API slot')).toBeDisabled();
    await page.getByRole('radio', { name: 'Shorter waits with the same number of completions' }).check();
    await button('Add an API slot').press('Enter');
    const table = page.getByRole('table', { name: 'Request outcomes, latency and API capacity' });
    for (const [label, values] of [
      ['Completed', ['72', '72']], ['Rejected / failed / unfinished', ['0 / 0 / 0', '0 / 0 / 0']],
      ['Mean end-to-end latency', ['200.667 ms', '64 ms']], ['Maximum end-to-end latency', ['576 ms', '64 ms']],
      ['Mean API queue wait', ['136.667 ms', '0 ms']], ['Mean database queue wait', ['0 ms', '0 ms']],
      ['API utilization', ['56.25%', '28.125%']], ['API busy-slot time', ['3,456 slot-ms', '3,456 slot-ms']],
      ['Completion throughput', ['11.71875 requests/s', '11.71875 requests/s']],
    ]) {
      await expect(table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: label, exact: true }) }).getByRole('cell')).toHaveText(values);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    const runs = await page.evaluate(async () => {
      const { runScenario } = await import('/__test__/engine.js');
      return window.latencyRuns.slice(1).map(({ config, result }) => ({ config, result, direct: runScenario(config) }));
    });
    expect(runs).toHaveLength(2);
    expect(runs[1].config).toEqual({ ...runs[0].config, api: { ...runs[0].config.api, capacity: 2 } });
    for (const { result, direct } of runs) expect(result).toEqual(direct);
    await button('Explore investigations').click();
    await expect(page.getByRole('heading', { name: 'Investigations', exact: true })).toBeFocused();
    await button('Start investigation: Slow requests').click();
    await button('Return to simulator').click();
    await expect(entry).toBeFocused();
    await expect(seed).toHaveValue('73');
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  });
}

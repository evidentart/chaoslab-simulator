import { expect, test } from '@playwright/test';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const start = (page) => button(page, 'Run incident');
const compare = (page) => page.getByRole('table', { name: /Request outcomes through drain/ });

async function inspectIncident(page) {
  await button(page, 'Explore investigations').click();
  await button(page, 'Start investigation: Database outage').click();
  await start(page).click();
  await expect(page.getByRole('status').filter({ hasText: 'Incident complete' })).toBeVisible();
  await button(page, 'Reveal service evidence').click();
  await expect(page.getByRole('heading', { name: 'Follow the request path' })).toBeFocused();
}

async function selectPrediction(page) {
  await page.getByRole('radio', { name: 'The database became unavailable' }).check();
  await expect(button(page, 'Recover the database earlier')).toBeDisabled();
  await page.getByRole('radio', { name: 'Rejections during downtime' }).check();
}

for (const base of ['/', '/chaoslab-simulator/']) {
  test(`investigates, compares, and replays a database outage at ${base}`, async ({ page }) => {
    await page.addInitScript(() => {
      window.investigationRuns = [];
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.type === 'start') {
          const run = { message: structuredClone(message) };
          window.investigationRuns.push(run);
          this.addEventListener('message', ({ data }) => {
            if (data.type === 'finished') run.result = data.result;
          });
        }
        return post.call(this, message, ...args);
      };
    });
    await page.setViewportSize({ width: 320, height: 850 });
    await page.goto(base);
    const seed = page.getByLabel('Random seed', { exact: true });
    await seed.fill('73');
    await button(page, 'Start simulation').click();
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();

    const entry = button(page, 'Explore investigations');
    await entry.press('Enter');
    await button(page, 'Start investigation: Database outage').press('Enter');
    await expect(page.getByRole('heading', { name: 'Why did successful API requests drop?' })).toBeFocused();
    expect(await page.evaluate(() => window.investigationRuns.length)).toBe(1);
    await expect(page.getByRole('heading', { name: 'Request activity', exact: true })).toHaveCount(0);
    await expect(start(page)).toBeEnabled();
    const worker = page.waitForEvent('worker');
    await start(page).press('Enter');
    expect(new URL((await worker).url()).pathname).toContain(`${base}assets/simulation.worker-`);
    await expect(page.getByRole('combobox', { name: 'Chart type' })).toHaveValue('bars');
    await expect(page.getByRole('status').filter({ hasText: 'Incident complete' })).toBeFocused();
    await expect(page.getByText('Failure observed at', { exact: false })).toHaveCount(0);
    await page.locator('.investigation .traffic-inspection-disclosure > summary').click();
    const bucket = page.getByRole('slider', { name: /Inspect time bucket/ });
    await bucket.fill('24');
    await expect(bucket).toHaveAttribute('aria-valuetext', /3,072, 3,200.*Offered 2, Completed 0, Rejected 2, Failed 1/);

    await button(page, 'Reveal service evidence').press('Enter');
    await expect(page.getByRole('heading', { name: 'Follow the request path' })).toBeFocused();
    await expect(page.getByText(/Failure observed at 3,072 ms and recovery observed at 5,120 ms/)).toBeVisible();
    await page.getByRole('radio', { name: 'The API ran out of capacity' }).check();
    await expect(page.getByRole('status').filter({ hasText: /Every offered request was accepted/ })).toBeVisible();
    await selectPrediction(page);
    await button(page, 'Recover the database earlier').press('Enter');
    const table = compare(page);
    await expect(table).toBeVisible();
    for (const [label, values] of [
      ['Offered', ['128', '128']], ['Completed', ['95', '119']], ['Completed share', ['74.22%', '92.97%']],
      ['Rejected', ['32', '8']], ['Failed', ['1', '1']], ['Database downtime', ['2,048 ms', '512 ms']],
    ]) {
      await expect(table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: label, exact: true }) }).getByRole('cell')).toHaveText(values);
    }
    await expect(page.getByText('24 more requests completed', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await button(page, 'Run earlier recovery again').click();
    await expect(table).toBeVisible();
    const guided = await page.evaluate(async () => {
      const { runScenario } = await import('/__test__/engine.js');
      return window.investigationRuns.slice(1).map(({ message, result }) => ({
        config: message.config, result, direct: runScenario(message.config),
      }));
    });
    expect(guided).toHaveLength(3);
    const [incident, replay, repeat] = guided;
    expect(replay.config).toEqual({
      ...incident.config,
      outages: { api: null, database: { ...incident.config.outages.database, recoveryAtMs: 3584 } },
    });
    expect(repeat).toEqual(replay);
    for (const { result, direct } of guided) expect(result).toEqual(direct);

    await button(page, 'Next investigation: Database saturation').click();
    await expect(button(page, 'Start investigation: Database saturation')).toBeFocused();
    await button(page, 'Start investigation: Database outage').click();
    await start(page).click();
    await button(page, 'Reveal service evidence').click();
    await selectPrediction(page);
    await button(page, 'Recover the database earlier').click();
    await expect(compare(page)).toBeVisible();
    await button(page, 'Restart investigation').click();
    await expect(start(page)).toBeEnabled();
    await expect(table).toHaveCount(0);
    await button(page, 'Return to simulator').click();
    await expect(entry).toBeFocused();
    await expect(seed).toHaveValue('73');
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
  });
}

test('preserves an imported preview when leaving the investigation', async ({ page }) => {
  await page.goto('/chaoslab-simulator/');
  await page.getByLabel('Random seed', { exact: true }).fill('73');
  const config = {
    modelVersion: 1, seed: 9, arrival: { horizonMs: 20, gapMs: 1 },
    api: { capacity: 1, queueCapacity: 2, durationMs: 1 },
    database: { capacity: 1, queueCapacity: 2, durationMs: 1 },
    limits: { maxDrainMs: 10, maxProcessedEvents: 100, maxScheduledEvents: 100, maxPendingEvents: 10, maxRequests: 20 },
  };
  await page.locator('input[type=file]').setInputFiles({
    name: 'scenario.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ formatVersion: 1, engineVersion: 'm3.0.0', config })),
  });
  const preview = page.getByRole('region', { name: 'Imported configuration' }).locator('pre');
  await expect(preview).toBeVisible();
  await inspectIncident(page);
  await button(page, 'Return to simulator').click();
  await expect(preview).toBeVisible();
  expect(JSON.parse(await preview.innerText())).toEqual(config);
  await button(page, 'Return to presets').click();
  await expect(page.getByLabel('Random seed', { exact: true })).toHaveValue('73');
});

test('keeps the baseline through a cancelled replay and disposes a pending replay on exit', async ({ page }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    const terminate = Worker.prototype.terminate;
    Worker.prototype.postMessage = function (message, ...args) {
      if (message.type === 'start' && message.config.outages?.database?.recoveryAtMs === 3584) {
        window.pendingReplay = { worker: this, start: message, terminated: false };
        return;
      }
      if (message.type === 'cancel' && window.pendingReplay?.worker === this) {
        const { config } = window.pendingReplay.start;
        void import('/__test__/engine.js').then(({ SimulationEngine }) => {
          const engine = new SimulationEngine(config);
          engine.step(256);
          engine.cancel();
          this.dispatchEvent(new MessageEvent('message', { data: { ...message, type: 'finished', result: engine.result() } }));
        });
        return;
      }
      return post.call(this, message, ...args);
    };
    Worker.prototype.terminate = function () {
      if (window.pendingReplay?.worker === this) window.pendingReplay.terminated = true;
      return terminate.call(this);
    };
    window.releaseReplay = () => post.call(window.pendingReplay.worker, window.pendingReplay.start);
  });
  await page.goto('/');
  await inspectIncident(page);
  await selectPrediction(page);
  await button(page, 'Recover the database earlier').click();
  await button(page, 'Cancel run').press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Run cancelled' })).toBeVisible();
  await expect(compare(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Request activity', exact: true })).toBeVisible();

  const retry = button(page, 'Run earlier recovery again');
  await retry.click();
  await page.evaluate(() => window.releaseReplay());
  await expect(compare(page)).toBeVisible();
  await retry.click();
  await expect(compare(page)).toHaveCount(0);
  await button(page, 'Return to simulator').click();
  expect(await page.evaluate(() => window.pendingReplay.terminated)).toBe(true);
  await button(page, 'Explore investigations').click();
  await button(page, 'Start investigation: Database outage').click();
  await page.evaluate(async () => {
    const { worker, start } = window.pendingReplay;
    const { runScenario } = await import('/__test__/engine.js');
    worker.dispatchEvent(new MessageEvent('message', {
      data: { type: 'finished', protocolVersion: start.protocolVersion, runId: start.runId, result: runScenario(start.config) },
    }));
  });
  await expect(start(page)).toBeEnabled();
  await expect(compare(page)).toHaveCount(0);
});

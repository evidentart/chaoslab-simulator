import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const scenario = {
  modelVersion: 3,
  seed: 4294967295,
  arrival: { kind: 'phased', horizonMs: 24, phases: [{ startMs: 0, gapMs: 3 }, { startMs: 7, gapMs: 2 }, { startMs: 14, gapMs: 4 }] },
  api: { capacity: 1, queueCapacity: 2, duration: { kind: 'fixed', durationMs: 1 } },
  database: { capacity: 1, queueCapacity: 2, duration: { kind: 'discrete_uniform', minMs: 2, maxMs: 5 } },
  limits: { maxDrainMs: 20, maxProcessedEvents: 100, maxScheduledEvents: 100, maxPendingEvents: 16, maxRequests: 20 },
  outages: { api: null, database: { failureAtMs: 3, recoveryAtMs: 6 } },
};
const file = (config = scenario, name = 'scenario.json') => ({
  name, mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({ formatVersion: 1, engineVersion: 'm3.0.0', config })),
});
const fileInput = (page) => page.locator('input[type=file]');
const action = (page, name) => page.getByRole('button', { name, exact: true });
const preview = (page) => page.getByRole('region', { name: 'Imported configuration' }).locator('pre');
const seed = (page) => page.getByLabel('Random seed', { exact: true });
const storage = (page) => page.evaluate(async () => ({
  local: Object.entries(localStorage), session: Object.entries(sessionStorage),
  databases: await indexedDB.databases(), caches: await caches.keys(),
}));

async function downloadScenario(page) {
  const event = page.waitForEvent('download');
  await action(page, 'Export Scenario').click();
  const download = await event;
  expect(download.suggestedFilename()).toBe('chaoslab-scenario-v1.json');
  const bytes = await readFile(await download.path());
  expect(bytes.length).toBeLessThanOrEqual(16_384);
  return bytes;
}

for (const base of ['/', '/chaoslab-simulator/']) {
  test(`imports and downloads locally, then explicitly submits the exact scenario at ${base}`, async ({ page }) => {
    await page.addInitScript(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.type === 'start') {
          window.scenarioSubmission = structuredClone(message);
          this.addEventListener('message', ({ data }) => {
            if (data.type === 'finished') window.scenarioResult = data.result;
          });
        }
        return post.call(this, message, ...args);
      };
    });
    await page.goto(base);
    const storageBefore = await storage(page);
    const requests = [];
    const workers = [];
    page.on('request', (request) => requests.push(request.url()));
    page.on('worker', (worker) => workers.push(worker.url()));
    const importButton = action(page, 'Import Scenario');
    await importButton.focus();
    const picker = page.waitForEvent('filechooser');
    await importButton.press('Enter');
    await (await picker).setFiles(file(scenario, 'saved-scenario.txt'));
    await expect(page.getByText('Scenario imported. Select Start simulation to run it.')).toBeVisible();
    await expect(importButton).toBeFocused();
    expect(JSON.parse(await preview(page).innerText())).toEqual(scenario);
    const exported = await downloadScenario(page);
    expect(JSON.parse(exported.toString('utf8'))).toEqual({ formatVersion: 1, engineVersion: 'm3.0.0', config: scenario });
    await fileInput(page).setInputFiles({ name: 'exported.json', mimeType: 'application/json', buffer: exported });
    await expect(page.getByText('Scenario imported. Select Start simulation to run it.')).toBeVisible();
    expect(JSON.parse(await preview(page).innerText())).toEqual(scenario);
    expect(await storage(page)).toEqual(storageBefore);
    expect(requests.filter((url) => /^https?:/.test(url))).toEqual([]);
    expect(workers).toEqual([]);

    const worker = page.waitForEvent('worker');
    await action(page, 'Start simulation').click();
    expect(new URL((await worker).url()).pathname).toContain(`${base}assets/simulation.worker-`);
    await expect(page.getByRole('heading', { name: 'Run completed' })).toBeVisible();
    const actual = await page.evaluate(async (config) => {
      const { runScenario } = await import('/__test__/engine.js');
      return { submitted: window.scenarioSubmission.config, result: window.scenarioResult, direct: runScenario(config) };
    }, scenario);
    expect(actual.submitted).toEqual(scenario);
    expect(actual.result).toEqual(actual.direct);
  });
}

test('failed imports preserve results and the draft, and the same file can be selected again', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/chaoslab-simulator/');
  await action(page, 'Start simulation').click();
  const results = page.getByRole('heading', { name: 'Run completed' });
  await expect(results).toBeVisible();
  await seed(page).fill('');
  await action(page, 'Export Scenario').click();
  await expect(page.getByRole('alert')).toContainText('Random seed');
  const invalid = { name: 'scenario.json', mimeType: 'application/json', buffer: Buffer.from('{"broken":}') };
  await fileInput(page).setInputFiles(invalid);
  await expect(page.getByRole('alert').filter({ hasText: 'Malformed JSON' })).toBeVisible();
  await expect(fileInput(page)).toHaveValue('');
  await expect(seed(page)).toHaveValue('');
  await expect(results).toBeVisible();

  await fileInput(page).setInputFiles(file());
  await expect(preview(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await fileInput(page).setInputFiles(invalid);
  await expect(page.getByRole('alert').filter({ hasText: 'Malformed JSON' })).toBeVisible();
  expect(JSON.parse(await preview(page).innerText())).toEqual(scenario);
  await expect(results).toBeVisible();
  await fileInput(page).setInputFiles(file());
  await expect(page.getByText('Scenario imported. Select Start simulation to run it.')).toBeVisible();
  await action(page, 'Return to presets').press('Enter');
  await expect(page.getByLabel('Starting preset')).toBeFocused();
  await expect(seed(page)).toHaveValue('');
  await expect(page.getByRole('alert')).toContainText('Random seed');
  await expect(results).toBeVisible();
  await seed(page).fill('42');
  expect(JSON.parse((await downloadScenario(page)).toString('utf8')).config.seed).toBe(42);
});

test('Reset and newer imports invalidate pending reads, and oversized files are rejected before reading', async ({ page }) => {
  await page.addInitScript(() => {
    const read = File.prototype.arrayBuffer;
    window.scenarioReads = [];
    File.prototype.arrayBuffer = function () {
      window.scenarioReads.push(this.name);
      if (this.name !== 'slow.json') return read.call(this);
      return new Promise((resolve, reject) => {
        window.releaseScenarioRead = async () => {
          try { resolve(await read.call(this)); } catch (error) { reject(error); }
        };
      });
    };
  });
  await page.goto('/');
  await fileInput(page).setInputFiles({ name: 'large.json', mimeType: 'application/json', buffer: Buffer.alloc(16_385, 32) });
  await expect(page.getByRole('alert')).toContainText('16,384 bytes');
  expect(await page.evaluate(() => window.scenarioReads)).toEqual([]);

  await fileInput(page).setInputFiles(file(scenario, 'slow.json'));
  await expect(page.getByText('Reading scenario file.')).toBeVisible();
  await expect(action(page, 'Start simulation')).toBeDisabled();
  await expect(action(page, 'Export Scenario')).toBeDisabled();
  await action(page, 'Reset').click();
  await page.evaluate(() => window.releaseScenarioRead());
  await expect(preview(page)).toHaveCount(0);
  await expect(seed(page)).toBeEnabled();

  await fileInput(page).setInputFiles(file(scenario, 'slow.json'));
  await expect(page.getByText('Reading scenario file.')).toBeVisible();
  const newest = { ...scenario, seed: 23 };
  const picker = page.waitForEvent('filechooser');
  await action(page, 'Import Scenario').click();
  await (await picker).setFiles(file(newest));
  await expect(preview(page)).toContainText('"seed": 23');
  await page.evaluate(() => window.releaseScenarioRead());
  expect(JSON.parse((await downloadScenario(page)).toString('utf8')).config).toEqual(newest);
});

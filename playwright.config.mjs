import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './browser-tests',
  testMatch: '**/*.browser.mjs',
  timeout: 30_000,
  workers: 1,
  reporter: 'line',
  use: {
    baseURL: 'http://127.0.0.1:4178',
    browserName: 'chromium',
    channel: process.env.CI_BROWSER_CHANNEL || 'chrome',
    headless: true,
    trace: { mode: 'retain-on-failure', screenshots: false },
  },
  webServer: {
    command: 'node browser-tests/server.mjs',
    url: 'http://127.0.0.1:4178/',
    reuseExistingServer: false,
    timeout: 15_000,
  },
});

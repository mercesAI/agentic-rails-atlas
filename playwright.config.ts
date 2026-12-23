import { defineConfig, devices } from '@playwright/test';

/** Set PLAYWRIGHT_CHANNEL=chrome to use an installed Chrome instead of the downloaded Chromium. */
const channel = process.env.PLAYWRIGHT_CHANNEL || undefined;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:4321', trace: 'retain-on-failure', channel },
  webServer: {
    // --ignore-lock keeps the server in the foreground, where Playwright can stop it: started by a coding agent, Astro would move it to the background and return.
    command: 'pnpm preview --port 4321 --ignore-lock',
    url: 'http://localhost:4321',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel, viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Desktop Chrome'], channel, viewport: { width: 375, height: 812 }, hasTouch: true } },
  ],
});

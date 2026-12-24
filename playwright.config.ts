import { defineConfig, devices } from '@playwright/test';

/** Scenarios start `pnpm dev` themselves and set their own time limits, see scenarios/README.md. */
export default defineConfig({
  testDir: 'scenarios',
  workers: 2,
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});

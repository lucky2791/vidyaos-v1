import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run the real API + the production PWA build.
 *   npm run build -w apps/web && npm run test:e2e -w apps/web
 * The database is reset and re-seeded first (e2e/global-setup.ts).
 * Set PW_CHROME_PATH to use an installed Chrome instead of Playwright's bundled browser.
 */
const launchOptions = process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {};

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure', screenshot: 'only-on-failure', launchOptions },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, launchOptions } },
    { name: 'mobile', use: { ...devices['Pixel 7'], launchOptions } },
  ],
  webServer: [
    { command: 'npm run dev -w apps/api', cwd: '../..', env: { AUTH_RATE_LIMIT_PER_MIN: '1000' }, url: 'http://localhost:4000/api/health', reuseExistingServer: true, timeout: 60_000 },
    { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 60_000 },
  ],
});

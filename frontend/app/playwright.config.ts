import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run the real API + the production PWA build.
 *   npm run test:e2e   (in frontend/)
 * They use their own ports (API 4100, web 4273) and build folder (dist-e2e), so an app
 * you are using on 4000/4173 is never touched.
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
  use: { baseURL: 'http://localhost:4273', trace: 'retain-on-failure', screenshot: 'only-on-failure', launchOptions },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, launchOptions } },
    { name: 'mobile', use: { ...devices['Pixel 7'], launchOptions } },
  ],
  webServer: [
    { command: 'npm run dev', cwd: '../../backend', env: { AUTH_RATE_LIMIT_PER_MIN: '1000', PORT: '4100', HOST: '127.0.0.1', SIGNUP_TEST_PAYMENTS: 'true', FEE_TEST_PAYMENTS: 'true', BASE_DOMAIN: 'localhost', PUBLIC_APP_URL: 'http://localhost:4273' }, url: 'http://127.0.0.1:4100/api/health', reuseExistingServer: false, timeout: 60_000 },
    // NODE_ENV=production, otherwise the build has no service worker.
    { command: 'npx vite build --outDir dist-e2e && npx vite preview --port 4273 --strictPort --outDir dist-e2e --bypass-lock', env: { NODE_ENV: 'production', BASE_DOMAIN: 'localhost', VITE_API_PROXY: 'http://127.0.0.1:4100', VITE_DEMO_MODE: 'true', LAN_TLS_KEY: '', LAN_TLS_CERT: '' }, url: 'http://localhost:4273', reuseExistingServer: false, timeout: 180_000 },
  ],
});

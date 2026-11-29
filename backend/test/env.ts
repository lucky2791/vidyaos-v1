import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';

/**
 * Tests run against a separate database (<name>_test, or TEST_DATABASE_URL /
 * TEST_DATABASE_URL_APP) that is wiped and re-seeded before every run.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));

const toTest = (url: string) => {
  const u = new URL(url);
  u.pathname = `${u.pathname.replace(/^\//, '')}_test`.replace(/(_test)+$/, '_test');
  u.pathname = '/' + u.pathname.replace(/^\//, '');
  return u.toString();
};

export function testConfig() {
  return loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? toTest(process.env.DATABASE_URL!),
    DATABASE_URL_APP: process.env.TEST_DATABASE_URL_APP ?? toTest(process.env.DATABASE_URL_APP!),
    OTP_DEV_ECHO: 'true',
    FEE_TEST_PAYMENTS: 'true',
    RUN_WORKER_IN_PROCESS: 'false',
    VAPID_PUBLIC_KEY: '',
    VAPID_PRIVATE_KEY: '',
    SMS_PROVIDER: 'log',
  });
}

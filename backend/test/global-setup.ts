import { migrate } from '../src/scripts/migrate.js';
import { seed } from '../src/scripts/seed.js';
import { testConfig } from './env.js';

export default async function setup() {
  const c = testConfig();
  await migrate(c.DATABASE_URL, c.APP_DB_PASSWORD, { reset: true, log: false });
  await seed(c.DATABASE_URL, { log: false });
}

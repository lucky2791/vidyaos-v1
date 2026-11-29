import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Fresh demo data for every E2E run (dates are relative to today). */
export default function globalSetup() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  if (process.env.E2E_SKIP_RESET === '1') return;
  execSync('npm run db:reset -w apps/api', { cwd: root, stdio: 'inherit' });
}

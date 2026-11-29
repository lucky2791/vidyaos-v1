import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Fresh demo data for every E2E run (dates are relative to today). */
export default function globalSetup() {
  const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
  if (process.env.E2E_SKIP_RESET === '1') return;
  // The reset erases the database, so a database on another computer is refused.
  const env = path.join(backend, '.env');
  if (!process.env.DATABASE_URL && existsSync(env)) process.loadEnvFile(env);
  const host = new URL(process.env.DATABASE_URL ?? 'postgres://localhost').hostname;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host) && process.env.E2E_ALLOW_REMOTE_DB !== '1') {
    throw new Error(`Browser tests erase the database, and DATABASE_URL points to ${host}. Point it at a local database first.`);
  }
  execSync('npm run db:reset', { cwd: backend, stdio: 'inherit' });
}

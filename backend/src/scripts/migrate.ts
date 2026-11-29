/**
 * Applies SQL migrations in order. Files 001–899 run once (tracked in schema_migrations);
 * files 900+ (grants) run on every migrate. `--reset` drops and recreates the schema first.
 * Also makes sure the application role `vidya_app` exists with APP_DB_PASSWORD.
 */
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { assertSafeToErase } from '../core/dbguard.js';
import { loadConfig } from '../config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// src/scripts → ../../migrations ; dist/scripts → ../migrations (copied by the build)
const MIGRATIONS_DIR = [path.join(here, '../../migrations'), path.join(here, '../migrations')].find(existsSync)!;

export async function migrate(databaseUrl: string, appPassword: string | undefined, opts: { reset?: boolean; log?: boolean } = {}) {
  if (opts.reset) assertSafeToErase(databaseUrl, 'erase the database (reset)');
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  const log = (m: string) => opts.log !== false && console.log(m);
  try {
    if (opts.reset) {
      log('↺ resetting schema public');
      await sql.unsafe('drop schema public cascade; create schema public;');
    }
    const [role] = await sql`select 1 from pg_roles where rolname = 'vidya_app'`;
    if (!role) {
      if (!appPassword) throw new Error('APP_DB_PASSWORD is required to create role vidya_app');
      await sql.unsafe(`create role vidya_app login password '${appPassword.replace(/'/g, "''")}'`);
      log('✓ created role vidya_app');
    }
    await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
    const applied = new Set((await sql<{ name: string }[]>`select name from schema_migrations`).map((r) => r.name));
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const always = Number(file.slice(0, 3)) >= 900;
      if (!always && applied.has(file)) continue;
      const text = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      await sql.begin(async (tx) => {
        await tx.unsafe(text);
        if (!always) await tx`insert into schema_migrations (name) values (${file})`;
      });
      log(`✓ ${file}`);
    }
  } finally {
    await sql.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const config = loadConfig();
  migrate(config.DATABASE_URL, config.APP_DB_PASSWORD, { reset: process.argv.includes('--reset') })
    .then(() => console.log('Migrations complete.'))
    .catch((err) => { console.error(err); process.exit(1); });
}

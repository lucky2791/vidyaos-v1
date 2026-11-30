import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { schemaSource } from '../db/generate.js';

/** Run after adding a migration: npm run db:schema (against a migrated local database). */
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set.');
// A remote database may be behind on migrations, which would write an old schema.
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
  throw new Error('Point DATABASE_URL at a migrated database on this computer.');
}
await writeFile(fileURLToPath(new URL('../db/schema.ts', import.meta.url)), await schemaSource(url));
console.log('Wrote src/db/schema.ts');

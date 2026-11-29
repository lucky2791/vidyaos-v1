/** Writes the OpenAPI document to docs/openapi.json (no database connection needed). */
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';
import { buildApp } from '../app.js';
import { Db, createSql } from '../core/db.js';

const config = loadConfig();
const db = new Db(createSql(config.DATABASE_URL_APP, 1));
const app = await buildApp(config, { db, logger: false });
await app.ready();
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../docs/openapi.json');
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(app.swagger(), null, 2));
console.log(`Wrote ${out} (${Object.keys((app.swagger() as any).paths).length} paths)`);
await app.close();
await db.close();

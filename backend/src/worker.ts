/** Standalone background worker process (use when the API runs on several instances). */
import pino from 'pino';
import { loadConfig } from './config.js';
import { Db, createSql } from './core/db.js';
import { startWorker } from './jobs/worker.js';

const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });
const db = new Db(createSql(config.DATABASE_URL_APP, 4));
const worker = startWorker(db, config, log);

const shutdown = async () => {
  await worker.stop();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

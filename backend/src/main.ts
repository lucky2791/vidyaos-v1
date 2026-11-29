import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { startWorker } from './jobs/worker.js';

const config = loadConfig();
const app = await buildApp(config);
const worker = config.RUN_WORKER_IN_PROCESS ? startWorker(app.deps.db, config, app.log) : null;

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await worker?.stop();
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: config.HOST, port: config.PORT });

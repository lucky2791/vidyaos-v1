import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf, requirePlatform } from '../../core/context.js';
import { audit } from '../../core/util.js';
import { and, desc, eq, ne, notInArray, sql } from 'drizzle-orm';
import { orm, report } from '../../core/orm.js';
import { outbox, schools } from '../../db/schema.js';

/** The newest backup file in BACKUP_DIR, if backups are written to a folder this server can read. */
async function lastBackup(dir: string | undefined) {
  if (!dir) return null;
  try {
    const names = (await readdir(dir)).filter((n) => /\.(dump|sql\.gz)$/.test(n));
    const files = await Promise.all(names.map(async (name) => ({ name, info: await stat(path.join(dir, name)) })));
    const [newest] = files.sort((a, b) => b.info.mtimeMs - a.info.mtimeMs);
    return newest ? { name: newest.name, at: newest.info.mtime.toISOString(), sizeKb: Math.round(newest.info.size / 1024), count: files.length } : null;
  } catch {
    return null;
  }
}

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config, errors } = app.deps;
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requirePlatform);
  const tags = ['System health (platform)'];

  app.get('/platform/health', { schema: { tags, summary: 'Server, background jobs, recent errors and last backup' } }, async () => {
    const data = await db.system(async (tx) => {
      const q = orm(tx);
      const [jobs] = await q.select({
        pending: sql<number>`count(*) filter (where ${outbox.status} = 'pending')::int`,
        failed: sql<number>`count(*) filter (where ${outbox.status} = 'failed')::int`,
        oldestPendingMinutes: sql<number>`coalesce(floor(extract(epoch from now() - min(${outbox.runAfter}) filter (where ${outbox.status} = 'pending' and ${outbox.runAfter} <= now())) / 60), 0)::int`,
      }).from(outbox).where(ne(outbox.status, 'done'));
      // The payload is left out: it can hold phone numbers and message text.
      const failedJobs = await q.select({
        id: outbox.id, kind: outbox.kind, schoolName: schools.name, attempts: outbox.attempts,
        lastError: sql<string | null>`left(${outbox.lastError}, 300)`, createdAt: outbox.createdAt,
      }).from(outbox).leftJoin(schools, eq(schools.id, outbox.schoolId)).where(eq(outbox.status, 'failed')).orderBy(desc(outbox.id)).limit(20);
      const [size] = await report<{ bytes: number }>(tx, sql`select pg_database_size(current_database()) as bytes`);
      return { jobs, failedJobs, databaseMb: Math.round(Number(size!.bytes) / 1048576) };
    });
    return {
      ...data,
      uptimeMinutes: Math.floor(process.uptime() / 60),
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      errors: errors.list(),
      backup: await lastBackup(config.BACKUP_DIR),
    };
  });

  app.post('/platform/health/retry-jobs', { schema: { tags, summary: 'Try failed background jobs again (login codes are not resent)' } },
    async (req) => db.system(async (tx) => {
      const rows = await orm(tx).update(outbox).set({ status: 'pending', attempts: 0, runAfter: sql`now()` })
        .where(and(eq(outbox.status, 'failed'), notInArray(outbox.kind, ['sms.otp', 'mail.otp']))).returning({ id: outbox.id });
      await audit(tx, req, { schoolId: null, userId: authOf(req).userId, action: 'platform.jobs_retried', entity: 'outbox', meta: { count: rows.length } });
      return { retried: rows.length };
    }));
};

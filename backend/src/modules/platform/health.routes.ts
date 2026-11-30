import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf, requirePlatform } from '../../core/context.js';
import { audit } from '../../core/util.js';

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
      const [jobs] = await tx<{ pending: number; failed: number; oldestPendingMinutes: number }[]>`
        select count(*) filter (where status = 'pending')::int as pending,
               count(*) filter (where status = 'failed')::int as failed,
               coalesce(floor(extract(epoch from now() - min(run_after) filter (where status = 'pending' and run_after <= now())) / 60), 0)::int as oldest_pending_minutes
        from outbox where status <> 'done'`;
      // The payload is left out: it can hold phone numbers and message text.
      const failedJobs = await tx`
        select o.id, o.kind, s.name as school_name, o.attempts, left(o.last_error, 300) as last_error, o.created_at
        from outbox o left join schools s on s.id = o.school_id where o.status = 'failed' order by o.id desc limit 20`;
      const [{ bytes }] = await tx<{ bytes: string }[]>`select pg_database_size(current_database()) as bytes`;
      return { jobs, failedJobs, databaseMb: Math.round(Number(bytes) / 1048576) };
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
      const rows = await tx`update outbox set status = 'pending', attempts = 0, run_after = now()
        where status = 'failed' and kind not in ('sms.otp', 'mail.otp') returning id`;
      await audit(tx, req, { schoolId: null, userId: authOf(req).userId, action: 'platform.jobs_retried', entity: 'outbox', meta: { count: rows.length } });
      return { retried: rows.length };
    }));
};

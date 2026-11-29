import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { forbidden } from '../../core/errors.js';
import { audit, todayIn } from '../../core/util.js';

// Not part of a school's records: secrets, device keys and internal queues.
const SKIP_TABLES = new Set(['school_logos', 'school_gateways', 'push_subscriptions', 'outbox', 'counters']);
const SECRET_COLUMNS = new Set(['passwordHash', 'totpSecret', 'totpLastStep', 'tokenHash', 'codeHash']);

export const dataExportRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);

  app.get('/school/data-export', {
    preHandler: requirePerm('settings.write'),
    config: { rateLimit: { max: 3, timeWindow: '10 minutes' } },
    schema: { tags: ['School'], summary: 'Everything the school has entered, as one JSON file (passwords and keys left out)' },
  }, async (req, reply) => {
    // The file holds pupils' details, so the right to export them is needed too.
    if (!authOf(req).permissions.has('students.export')) throw forbidden();
    const schoolId = schoolOf(req);
    const today = todayIn('Asia/Kolkata');
    const data = await withTenant(req, async (tx) => {
      const tables = await tx<{ name: string }[]>`
        select c.table_name as name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
        where c.table_schema = 'public' and c.column_name = 'school_id' and t.table_type = 'BASE TABLE' order by 1`;
      const out: Record<string, unknown> = {
        exportedOn: today,
        school: (await tx`select * from schools where id = ${schoolId}`)[0],
      };
      for (const { name } of tables) {
        if (SKIP_TABLES.has(name)) continue;
        // Row security limits the rows too; the condition says so plainly.
        const rows = await tx<Record<string, unknown>[]>`select * from ${tx(name)} where school_id = ${schoolId}`;
        out[name] = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SECRET_COLUMNS.has(k))));
      }
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'school.data_exported', entity: 'school', entityId: schoolId });
      return out;
    });
    return reply.header('Content-Type', 'application/json; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="school-data-${today}.json"`)
      .send(JSON.stringify(data));
  });
};

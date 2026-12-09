import { eq, getTableColumns, getTableName } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { forbidden } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { audit, todayIn } from '../../core/util.js';
import * as schema from '../../db/schema.js';

// Not part of a school's records: secrets, device keys and internal queues.
const SKIP_TABLES = new Set(['school_logos', 'person_photos', 'school_gateways', 'push_subscriptions', 'outbox', 'counters']);
const SECRET_COLUMNS = new Set(['passwordHash', 'totpSecret', 'totpLastStep', 'tokenHash', 'codeHash']);
// Every table that holds a school's rows, including ones added later (the definitions are generated).
const SCHOOL_TABLES = (Object.values(schema) as PgTable[])
  .filter((t) => 'schoolId' in getTableColumns(t) && !SKIP_TABLES.has(getTableName(t)))
  .sort((a, b) => getTableName(a).localeCompare(getTableName(b)));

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
      const q = orm(tx);
      const out: Record<string, unknown> = {
        exportedOn: today,
        school: (await q.select().from(schema.schools).where(eq(schema.schools.id, schoolId)))[0],
      };
      for (const table of SCHOOL_TABLES) {
        // Row security limits the rows too; the condition says so plainly.
        const rows = await q.select().from(table).where(eq((getTableColumns(table) as any).schoolId, schoolId));
        out[getTableName(table)] = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SECRET_COLUMNS.has(k))));
      }
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'school.data_exported', entity: 'school', entityId: schoolId });
      return out;
    });
    return reply.header('Content-Type', 'application/json; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="school-data-${today}.json"`)
      .send(JSON.stringify(data));
  });
};

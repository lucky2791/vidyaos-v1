import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requirePerm, withTenant } from '../../core/context.js';
import { isoDate, offsetOf, pageQuery } from '../../core/util.js';

export const auditRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);

  app.get('/audit', {
    preHandler: requirePerm('audit.read'),
    schema: {
      tags: ['Audit'], summary: 'Immutable audit log of every change in this school',
      querystring: pageQuery.extend({ action: z.string().max(60).optional(), entity: z.string().max(40).optional(), userId: z.string().uuid().optional(), from: isoDate.optional(), to: isoDate.optional() }),
    },
  }, async (req) => withTenant(req, async (tx) => {
    const q = req.query;
    const where = tx`a.school_id = app_school_id()
      ${q.action ? tx`and a.action ilike ${q.action + '%'}` : tx``}
      ${q.entity ? tx`and a.entity = ${q.entity}` : tx``}
      ${q.userId ? tx`and a.user_id = ${q.userId}` : tx``}
      ${q.from ? tx`and a.created_at >= ${q.from}::date` : tx``}
      ${q.to ? tx`and a.created_at < ${q.to}::date + 1` : tx``}`;
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from audit_log a where ${where}`;
    const items = await tx`
      select a.id, a.action, a.entity, a.entity_id, a.meta, a.ip, a.created_at, u.name as user_name
      from audit_log a left join users u on u.id = a.user_id where ${where} order by a.created_at desc, a.id desc
      limit ${q.pageSize} offset ${offsetOf(q)}`;
    const actions = (await tx`select distinct split_part(action, '.', 1) as a from audit_log where school_id = app_school_id() order by 1`).map((r: any) => r.a);
    return { items, total, page: q.page, pageSize: q.pageSize, actions };
  }));
};

import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requirePerm, withTenant } from '../../core/context.js';
import { isoDate, offsetOf, pageQuery } from '../../core/util.js';
import { and, desc, eq, gte, ilike, lt, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { auditLog, users } from '../../db/schema.js';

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
    const db = orm(tx);
    const mine = eq(auditLog.schoolId, sql`app_school_id()`);
    const where = and(
      mine,
      q.action ? ilike(auditLog.action, `${q.action}%`) : undefined,
      q.entity ? eq(auditLog.entity, q.entity) : undefined,
      q.userId ? eq(auditLog.userId, q.userId) : undefined,
      q.from ? gte(auditLog.createdAt, sql`${q.from}::date`) : undefined,
      q.to ? lt(auditLog.createdAt, sql`${q.to}::date + 1`) : undefined,
    );
    const total = await db.$count(auditLog, where);
    const items = await db.select({
      id: auditLog.id, action: auditLog.action, entity: auditLog.entity, entityId: auditLog.entityId, meta: auditLog.meta, ip: auditLog.ip,
      createdAt: auditLog.createdAt, userName: users.name,
    }).from(auditLog).leftJoin(users, eq(users.id, auditLog.userId)).where(where)
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id)).limit(q.pageSize).offset(offsetOf(q));
    const actions = (await db.selectDistinct({ a: sql<string>`split_part(${auditLog.action}, '.', 1)` }).from(auditLog).where(mine).orderBy(sql`1`))
      .map((r) => r.a);
    return { items, total, page: q.page, pageSize: q.pageSize, actions };
  }));
};

import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { audit, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { cashExpected, decide } from './controls.js';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { orm } from '../../core/orm.js';
import { approvalRequests, cashClosings, users } from '../../db/schema.js';

export const controlsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Accounts'];

  app.get('/approvals/fees', { preHandler: requirePerm('fees.write', 'settings.write'), schema: { tags, summary: 'Concessions and reversals asked for; administrators see all, others their own' } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const all = a.permissions.has('settings.write');
      const asker = alias(users, 'asker');
      const decider = alias(users, 'decider');
      const items = await orm(tx).select({
        id: approvalRequests.id, kind: approvalRequests.kind, summary: approvalRequests.summary, payload: approvalRequests.payload,
        status: approvalRequests.status, note: approvalRequests.note, createdAt: approvalRequests.createdAt, decidedAt: approvalRequests.decidedAt,
        requestedByName: sql<string | null>`${asker.name}`, decidedByName: sql<string | null>`${decider.name}`,
      }).from(approvalRequests)
        .leftJoin(asker, eq(asker.id, approvalRequests.requestedBy))
        .leftJoin(decider, eq(decider.id, approvalRequests.decidedBy))
        .where(all ? undefined : eq(approvalRequests.requestedBy, a.userId))
        .orderBy(desc(sql`${approvalRequests.status} = 'pending'`), desc(approvalRequests.createdAt)).limit(100);
      return { canDecide: all, items };
    }));

  app.post('/approvals/fees/:id', {
    preHandler: requirePerm('settings.write'),
    schema: { tags, summary: 'Approve or reject', params: z.object({ id: z.string().uuid() }), body: z.object({ approve: z.boolean(), note: z.string().trim().max(200).default('') }) },
  }, async (req) => withTenant(req, async (tx) => {
    await decide(tx, req, req.params.id, req.body.approve, req.body.note);
    return { ok: true };
  }));

  app.get('/accounts/closings', { preHandler: requirePerm('reports.read', 'fees.collect'), schema: { tags, summary: 'Today\'s expected cash and earlier closings' } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const s = await getSettings(tx, schoolOf(req), ['school.timezone']);
      const today = todayIn(s['school.timezone']);
      const all = a.permissions.has('settings.write');
      const items = await orm(tx).select({
        id: cashClosings.id, closingDate: cashClosings.closingDate, expectedPaise: cashClosings.expectedPaise, countedPaise: cashClosings.countedPaise,
        note: cashClosings.note, userName: users.name,
      }).from(cashClosings).innerJoin(users, eq(users.id, cashClosings.userId))
        .where(all ? undefined : eq(cashClosings.userId, a.userId))
        .orderBy(desc(cashClosings.closingDate), asc(users.name)).limit(100);
      return { today, expectedPaise: await cashExpected(tx, a.userId, today, s['school.timezone']), items };
    }));

  app.post('/accounts/closings', {
    preHandler: requirePerm('fees.collect'),
    schema: { tags, summary: 'Record the cash counted at the end of today (once a day)', body: z.object({ countedPaise: z.number().int().min(0).max(1_000_000_000), note: z.string().trim().max(200).default('') }) },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const userId = authOf(req).userId;
    const row = await withTenant(req, async (tx) => {
      const s = await getSettings(tx, schoolId, ['school.timezone']);
      const today = todayIn(s['school.timezone']);
      const expected = await cashExpected(tx, userId, today, s['school.timezone']);
      // A second closing the same day is refused by the database: the first count stands.
      await orm(tx).insert(cashClosings).values({ schoolId, closingDate: today, userId, expectedPaise: expected, countedPaise: req.body.countedPaise, note: req.body.note || null });
      await audit(tx, req, { schoolId, userId, action: 'cash.closed', entity: 'cash_closing', meta: { date: today, expected, counted: req.body.countedPaise } });
      return { expectedPaise: expected, differencePaise: req.body.countedPaise - expected };
    });
    return reply.status(201).send(row);
  });
};

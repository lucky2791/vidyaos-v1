import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { audit, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { cashExpected, decide } from './controls.js';

export const controlsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Accounts'];

  app.get('/approvals/fees', { preHandler: requirePerm('fees.write', 'settings.write'), schema: { tags, summary: 'Concessions and reversals asked for; administrators see all, others their own' } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const all = a.permissions.has('settings.write');
      const items = await tx`
        select r.id, r.kind, r.summary, r.payload, r.status, r.note, r.created_at, r.decided_at, u.name as requested_by_name, d.name as decided_by_name
        from approval_requests r left join users u on u.id = r.requested_by left join users d on d.id = r.decided_by
        where ${all ? tx`true` : tx`r.requested_by = ${a.userId}`} order by (r.status = 'pending') desc, r.created_at desc limit 100`;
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
      const items = await tx`select c.id, c.closing_date, c.expected_paise, c.counted_paise, c.note, u.name as user_name
        from cash_closings c join users u on u.id = c.user_id where ${all ? tx`true` : tx`c.user_id = ${a.userId}`} order by c.closing_date desc, u.name limit 100`;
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
      await tx`insert into cash_closings (school_id, closing_date, user_id, expected_paise, counted_paise, note)
        values (${schoolId}, ${today}, ${userId}, ${expected}, ${req.body.countedPaise}, ${req.body.note || null})`;
      await audit(tx, req, { schoolId, userId, action: 'cash.closed', entity: 'cash_closing', meta: { date: today, expected, counted: req.body.countedPaise } });
      return { expectedPaise: expected, differencePaise: req.body.countedPaise - expected };
    });
    return reply.status(201).send(row);
  });
};

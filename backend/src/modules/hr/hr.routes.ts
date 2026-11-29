import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, daysBetween, enqueue, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';

const id = z.object({ id: z.string().uuid() });

const todayOf = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);

const leaveRows = (tx: Tx, where: ReturnType<Tx>) => tx`
  select l.id, l.user_id, l.kind, l.from_date, l.to_date, l.reason, l.status, l.decision_note, u.name, u.designation, d.name as decided_by_name
  from staff_leaves l join users u on u.id = l.user_id left join users d on d.id = l.decided_by
  where ${where}
  order by (l.status = 'pending') desc, l.created_at desc, l.id limit 100`;

export const hrRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  // Every staff member has their own leave and attendance; parents have none.
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Staff HR'];
  const manage = requirePerm('hr.manage');

  app.get('/hr/me', { schema: { tags, summary: 'My leave requests and my attendance this month' } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const month = (await todayOf(tx, schoolOf(req))).slice(0, 7);
      const attendance = await tx`select date, status from staff_attendance where user_id = ${a.userId} and to_char(date, 'YYYY-MM') = ${month} order by date`;
      return { month, attendance, leaves: await leaveRows(tx, tx`l.user_id = ${a.userId}`) };
    }));

  app.post('/hr/leaves', {
    schema: { tags, summary: 'Ask for my own leave', body: z.object({ kind: z.enum(['casual', 'sick', 'other']), fromDate: isoDate, toDate: isoDate, reason: z.string().trim().min(3).max(500) }) },
  }, async (req, reply) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      const today = await todayOf(tx, schoolId);
      // Sick leave is often reported after the fact, up to a week back.
      if (daysBetween(today, b.fromDate) < (b.kind === 'sick' ? -7 : 0)) throw badRequest(b.kind === 'sick' ? 'Sick leave can be filed up to 7 days back.' : 'Leave cannot start in the past.');
      if (b.toDate < b.fromDate) throw badRequest('The last day cannot be before the first day.');
      if (daysBetween(b.fromDate, b.toDate) >= 60) throw badRequest('One request can cover at most 60 days.');
      await tx`select 1 from users where id = ${a.userId} for update`;
      const [overlap] = await tx`select 1 from staff_leaves where user_id = ${a.userId} and status in ('pending', 'approved')
        and from_date <= ${b.toDate} and to_date >= ${b.fromDate}`;
      if (overlap) throw conflict('You already have a leave request for some of these days.');
      const [made] = await tx<{ id: string }[]>`insert into staff_leaves (school_id, user_id, kind, from_date, to_date, reason)
        values (${schoolId}, ${a.userId}, ${b.kind}, ${b.fromDate}, ${b.toDate}, ${b.reason}) returning *`;
      const approvers = await tx<{ id: string }[]>`select u.id from users u join roles r on r.id = u.role_id
        where 'hr.manage' = any(r.permissions) and u.status = 'active' and u.id <> ${a.userId}`;
      if (approvers.length) {
        await enqueue(tx, schoolId, 'notify', { userIds: approvers.map((x) => x.id), kind: 'staff.leave', title: `${a.name} asked for leave`, body: `${b.fromDate} to ${b.toDate} · ${b.kind}`, link: '/hr' });
      }
      await audit(tx, req, { schoolId, userId: a.userId, action: 'staff_leave.requested', entity: 'staff_leave', entityId: made.id });
      return made;
    });
    return reply.status(201).send(row);
  });

  app.post('/hr/leaves/:id/cancel', { schema: { tags, summary: 'Cancel my pending request', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [row] = await tx`update staff_leaves set status = 'cancelled' where id = ${req.params.id} and user_id = ${authOf(req).userId} and status = 'pending' returning id`;
      if (!row) throw conflict('Only your own pending request can be cancelled.');
      return { ok: true };
    }));

  app.get('/hr/leaves', { preHandler: manage, schema: { tags, summary: 'Staff leave requests, pending first' } },
    async (req) => withTenant(req, async (tx) => leaveRows(tx, tx`true`)));

  app.post('/hr/leaves/:id/decide', {
    preHandler: manage,
    schema: { tags, summary: 'Approve or reject a colleague\'s request', params: id, body: z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(300).default('') }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const { decision, note } = req.body;
    const [l] = await tx<{ userId: string }[]>`select user_id from staff_leaves where id = ${req.params.id}`;
    if (!l) throw notFound('Leave request');
    if (l.userId === a.userId) throw forbidden('Someone else has to decide your own leave.');
    const [row] = await tx<{ id: string; fromDate: string; toDate: string }[]>`
      update staff_leaves set status = ${decision}, decision_note = ${note || null}, decided_by = ${a.userId}, decided_at = now()
      where id = ${req.params.id} and status = 'pending' returning *`;
    if (!row) throw conflict('This request has already been closed.');
    await enqueue(tx, schoolId, 'notify', { userIds: [l.userId], kind: 'staff.leave', title: `Your leave was ${decision}`, body: `${row.fromDate} to ${row.toDate}${note ? ` · ${note}` : ''}`, link: '/hr' });
    await audit(tx, req, { schoolId, userId: a.userId, action: `staff_leave.${decision}`, entity: 'staff_leave', entityId: row.id });
    return row;
  }));

  app.get('/hr/attendance', {
    preHandler: manage,
    schema: { tags, summary: 'All staff with their status on a date', querystring: z.object({ date: isoDate.optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const date = req.query.date ?? (await todayOf(tx, schoolOf(req)));
    const staff = await tx`
      select u.id, u.name, u.designation, a.status,
        exists (select 1 from staff_leaves l where l.user_id = u.id and l.status = 'approved' and ${date} between l.from_date and l.to_date) as on_leave
      from users u join roles r on r.id = u.role_id left join staff_attendance a on a.user_id = u.id and a.date = ${date}
      where r.key <> 'parent' and u.status = 'active' order by u.name`;
    return { date, staff };
  }));

  app.put('/hr/attendance', {
    preHandler: manage,
    schema: { tags, summary: 'Save staff attendance for a date', body: z.object({ date: isoDate, entries: z.array(z.object({ userId: z.string().uuid(), status: z.enum(['P', 'A', 'L', 'H']) })).min(1).max(500) }) },
  }, async (req) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const { date, entries } = req.body;
    return withTenant(req, async (tx) => {
      if (date > (await todayOf(tx, schoolId))) throw badRequest('Attendance cannot be marked for a future date.');
      const ids = entries.map((e) => e.userId);
      const found = await tx`select u.id from users u join roles r on r.id = u.role_id where u.id in ${tx(ids)} and r.key <> 'parent'`;
      if (found.length !== new Set(ids).size) throw badRequest('Some people are not staff of this school.');
      for (const e of entries) {
        await tx`insert into staff_attendance (school_id, user_id, date, status, marked_by) values (${schoolId}, ${e.userId}, ${date}, ${e.status}, ${a.userId})
          on conflict (user_id, date) do update set status = excluded.status, marked_by = excluded.marked_by, marked_at = now()`;
      }
      await audit(tx, req, { schoolId, userId: a.userId, action: 'staff_attendance.saved', entity: 'staff_attendance', meta: { date, count: entries.length } });
      return { saved: entries.length };
    });
  });
};

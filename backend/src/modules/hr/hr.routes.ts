import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, daysBetween, enqueue, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, arrayContains, asc, desc, eq, gte, inArray, lte, ne, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { orm } from '../../core/orm.js';
import { roles, staffAttendance, staffLeaves, users } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });

const todayOf = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);

const decider = alias(users, 'decider');
const leaveRows = (tx: Tx, where?: SQL) => orm(tx).select({
  id: staffLeaves.id, userId: staffLeaves.userId, kind: staffLeaves.kind, fromDate: staffLeaves.fromDate, toDate: staffLeaves.toDate,
  reason: staffLeaves.reason, status: staffLeaves.status, decisionNote: staffLeaves.decisionNote,
  name: users.name, designation: users.designation, decidedByName: sql<string | null>`${decider.name}`,
}).from(staffLeaves)
  .innerJoin(users, eq(users.id, staffLeaves.userId))
  .leftJoin(decider, eq(decider.id, staffLeaves.decidedBy))
  .where(where)
  .orderBy(desc(sql`${staffLeaves.status} = 'pending'`), desc(staffLeaves.createdAt), asc(staffLeaves.id))
  .limit(100);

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
      const attendance = await orm(tx).select({ date: staffAttendance.date, status: staffAttendance.status }).from(staffAttendance)
        .where(and(eq(staffAttendance.userId, a.userId), sql`to_char(${staffAttendance.date}, 'YYYY-MM') = ${month}`))
        .orderBy(asc(staffAttendance.date));
      return { month, attendance, leaves: await leaveRows(tx, eq(staffLeaves.userId, a.userId)) };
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
      const q = orm(tx);
      await q.select({ id: users.id }).from(users).where(eq(users.id, a.userId)).for('update');
      const [overlap] = await q.select({ id: staffLeaves.id }).from(staffLeaves).where(and(
        eq(staffLeaves.userId, a.userId), inArray(staffLeaves.status, ['pending', 'approved']),
        lte(staffLeaves.fromDate, b.toDate), gte(staffLeaves.toDate, b.fromDate)));
      if (overlap) throw conflict('You already have a leave request for some of these days.');
      const [inserted] = await q.insert(staffLeaves)
        .values({ schoolId, userId: a.userId, kind: b.kind, fromDate: b.fromDate, toDate: b.toDate, reason: b.reason }).returning();
      const made = inserted!;
      const approvers = await q.select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
        .where(and(arrayContains(roles.permissions, ['hr.manage']), eq(users.status, 'active'), ne(users.id, a.userId)));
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
      const [row] = await orm(tx).update(staffLeaves).set({ status: 'cancelled' })
        .where(and(eq(staffLeaves.id, req.params.id), eq(staffLeaves.userId, authOf(req).userId), eq(staffLeaves.status, 'pending')))
        .returning({ id: staffLeaves.id });
      if (!row) throw conflict('Only your own pending request can be cancelled.');
      return { ok: true };
    }));

  app.get('/hr/leaves', { preHandler: manage, schema: { tags, summary: 'Staff leave requests, pending first' } },
    async (req) => withTenant(req, async (tx) => leaveRows(tx)));

  app.post('/hr/leaves/:id/decide', {
    preHandler: manage,
    schema: { tags, summary: 'Approve or reject a colleague\'s request', params: id, body: z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(300).default('') }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const { decision, note } = req.body;
    const q = orm(tx);
    const [l] = await q.select({ userId: staffLeaves.userId }).from(staffLeaves).where(eq(staffLeaves.id, req.params.id));
    if (!l) throw notFound('Leave request');
    if (l.userId === a.userId) throw forbidden('Someone else has to decide your own leave.');
    const [row] = await q.update(staffLeaves)
      .set({ status: decision, decisionNote: note || null, decidedBy: a.userId, decidedAt: sql`now()` })
      .where(and(eq(staffLeaves.id, req.params.id), eq(staffLeaves.status, 'pending'))).returning();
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
    const q = orm(tx);
    const away = q.select({ one: sql`1` }).from(staffLeaves).where(and(
      eq(staffLeaves.userId, users.id), eq(staffLeaves.status, 'approved'), sql`${date} between ${staffLeaves.fromDate} and ${staffLeaves.toDate}`));
    const staff = await q.select({
      id: users.id, name: users.name, designation: users.designation, status: staffAttendance.status,
      onLeave: sql<boolean>`exists ${away}`,
    }).from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .leftJoin(staffAttendance, and(eq(staffAttendance.userId, users.id), eq(staffAttendance.date, date)))
      .where(and(ne(roles.key, 'parent'), eq(users.status, 'active')))
      .orderBy(asc(users.name));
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
      const q = orm(tx);
      const found = await q.select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
        .where(and(inArray(users.id, ids), ne(roles.key, 'parent')));
      if (found.length !== new Set(ids).size) throw badRequest('Some people are not staff of this school.');
      for (const e of entries) {
        await q.insert(staffAttendance).values({ schoolId, userId: e.userId, date, status: e.status, markedBy: a.userId })
          .onConflictDoUpdate({ target: [staffAttendance.userId, staffAttendance.date], set: { status: e.status, markedBy: a.userId, markedAt: sql`now()` } });
      }
      await audit(tx, req, { schoolId, userId: a.userId, action: 'staff_attendance.saved', entity: 'staff_attendance', meta: { date, count: entries.length } });
      return { saved: entries.length };
    });
  });
};

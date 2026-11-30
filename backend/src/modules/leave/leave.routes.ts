import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, daysBetween, enqueue, isoDate, offsetOf, pageQuery, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, asc, count, desc, eq, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { orm } from '../../core/orm.js';
import { classes, leaveRequests, sections, students, users } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
const MAX_DAYS = 30;

export const leaveBody = z.object({ fromDate: isoDate, toDate: isoDate, reason: z.string().trim().min(3).max(500) });

/** Condition over sections: principals and admins decide for the whole school; a class teacher only for their own. */
const scopeOf = (a: AuthContext) => (a.permissions.has('attendance.mark_any') ? undefined : eq(sections.classTeacherId, a.userId));

const requester = alias(users, 'requester');
const decider = alias(users, 'decider');

const leaveRows = (tx: Tx, where: SQL | undefined, limit: number, offset: number) => orm(tx).select({
  id: leaveRequests.id, studentId: leaveRequests.studentId, fromDate: leaveRequests.fromDate, toDate: leaveRequests.toDate,
  reason: leaveRequests.reason, status: leaveRequests.status, decisionNote: leaveRequests.decisionNote, decidedAt: leaveRequests.decidedAt,
  createdAt: leaveRequests.createdAt, firstName: students.firstName, lastName: students.lastName, rollNo: students.rollNo,
  sectionLabel: sql<string>`${classes.name} || '-' || ${sections.name}`,
  requestedByName: sql<string | null>`${requester.name}`, decidedByName: sql<string | null>`${decider.name}`,
}).from(leaveRequests)
  .innerJoin(students, eq(students.id, leaveRequests.studentId))
  .innerJoin(sections, eq(sections.id, students.sectionId))
  .innerJoin(classes, eq(classes.id, sections.classId))
  .leftJoin(requester, eq(requester.id, leaveRequests.requestedBy))
  .leftJoin(decider, eq(decider.id, leaveRequests.decidedBy))
  .where(where)
  .orderBy(desc(sql`${leaveRequests.status} = 'pending'`), desc(leaveRequests.createdAt), asc(leaveRequests.id))
  .limit(limit).offset(offset);

/** Leave requests of one student (parent app). The caller must already have checked the guardian link. */
export const studentLeaves = (tx: Tx, studentId: string) => leaveRows(tx, eq(leaveRequests.studentId, studentId), 60, 0);

/** Creates a request for a student and tells the class teacher. The caller must already have checked the guardian link. */
export async function requestLeave(tx: Tx, a: AuthContext, schoolId: string, studentId: string, b: z.infer<typeof leaveBody>) {
  const s = await getSettings(tx, schoolId, ['school.timezone']);
  if (b.fromDate < todayIn(s['school.timezone'])) throw badRequest('Leave cannot start in the past.');
  if (b.toDate < b.fromDate) throw badRequest('The last day cannot be before the first day.');
  if (daysBetween(b.fromDate, b.toDate) >= MAX_DAYS) throw badRequest(`One request can cover at most ${MAX_DAYS} days.`);
  // Lock the student so two parents cannot create overlapping requests at the same moment.
  const q = orm(tx);
  const [st] = await q.select({ firstName: students.firstName, teacherId: sections.classTeacherId }).from(students)
    .innerJoin(sections, eq(sections.id, students.sectionId)).where(eq(students.id, studentId)).for('update', { of: students });
  if (!st) throw notFound('Student');
  const [overlap] = await q.select({ id: leaveRequests.id }).from(leaveRequests).where(and(
    eq(leaveRequests.studentId, studentId), inArray(leaveRequests.status, ['pending', 'approved']),
    lte(leaveRequests.fromDate, b.toDate), gte(leaveRequests.toDate, b.fromDate)));
  if (overlap) throw conflict('There is already a leave request for some of these days.');
  const [row] = await q.insert(leaveRequests)
    .values({ schoolId, studentId, fromDate: b.fromDate, toDate: b.toDate, reason: b.reason, requestedBy: a.userId })
    .returning();
  if (st.teacherId) {
    await enqueue(tx, schoolId, 'notify', {
      userIds: [st.teacherId], kind: 'leave.requested', title: `Leave request for ${st.firstName}`,
      body: `${b.fromDate} to ${b.toDate} · ${b.reason.slice(0, 100)}`, link: '/leaves',
    });
  }
  return row!;
}

export const leaveRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  // Parents use the /parent/... leave endpoints, which check the guardian link.
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Leave'];
  const decide = requirePerm('leave.decide');

  app.get('/leaves', {
    preHandler: decide,
    schema: { tags, summary: 'Leave requests I can decide, pending first', querystring: pageQuery.extend({ status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const q = req.query;
    const where = and(scopeOf(a), q.status ? eq(leaveRequests.status, q.status) : undefined);
    const [found] = await orm(tx).select({ total: count() }).from(leaveRequests)
      .innerJoin(students, eq(students.id, leaveRequests.studentId))
      .innerJoin(sections, eq(sections.id, students.sectionId))
      .where(where);
    const total = found!.total;
    const items = await leaveRows(tx, where, q.pageSize, offsetOf(q));
    return { items, total, page: q.page, pageSize: q.pageSize };
  }));

  app.post('/leaves/:id/decide', {
    preHandler: decide,
    schema: { tags, summary: 'Approve or reject a pending request (notifies the parent)', params: id, body: z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(300).default('') }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const { decision, note } = req.body;
    const q = orm(tx);
    const [found] = await q.select({ requestedBy: leaveRequests.requestedBy, firstName: students.firstName }).from(leaveRequests)
      .innerJoin(students, eq(students.id, leaveRequests.studentId))
      .innerJoin(sections, eq(sections.id, students.sectionId))
      .where(and(eq(leaveRequests.id, req.params.id), scopeOf(a)));
    if (!found) throw notFound('Leave request');
    const [row] = await q.update(leaveRequests)
      .set({ status: decision, decisionNote: note || null, decidedBy: a.userId, decidedAt: sql`now()` })
      .where(and(eq(leaveRequests.id, req.params.id), eq(leaveRequests.status, 'pending'))).returning();
    if (!row) throw conflict('This request has already been closed.');
    if (found.requestedBy) {
      await enqueue(tx, schoolId, 'notify', {
        userIds: [found.requestedBy], kind: 'leave.decided', title: `Leave ${decision} for ${found.firstName}`,
        body: `${row.fromDate} to ${row.toDate}${note ? ` · ${note}` : ''}`, link: '/leaves',
      });
    }
    await audit(tx, req, { schoolId, userId: a.userId, action: `leave.${decision}`, entity: 'leave_request', entityId: row.id });
    return row;
  }));
};

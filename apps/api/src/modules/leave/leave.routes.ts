import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, daysBetween, enqueue, isoDate, offsetOf, pageQuery, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';

const id = z.object({ id: z.string().uuid() });
const MAX_DAYS = 30;

export const leaveBody = z.object({ fromDate: isoDate, toDate: isoDate, reason: z.string().trim().min(3).max(500) });

/** Principals and admins decide for the whole school; a class teacher only for their own sections. */
const scopeOf = (tx: Tx, a: AuthContext) =>
  a.permissions.has('attendance.mark_any') ? tx`true` : tx`se.class_teacher_id = ${a.userId}`;

const leaveRows = (tx: Tx, where: ReturnType<typeof scopeOf>, limit: number, offset: number) => tx`
  select l.id, l.student_id, l.from_date, l.to_date, l.reason, l.status, l.decision_note, l.decided_at, l.created_at,
    st.first_name, st.last_name, st.roll_no, c.name || '-' || se.name as section_label,
    rq.name as requested_by_name, dc.name as decided_by_name
  from leave_requests l
  join students st on st.id = l.student_id join sections se on se.id = st.section_id join classes c on c.id = se.class_id
  left join users rq on rq.id = l.requested_by left join users dc on dc.id = l.decided_by
  where ${where}
  order by (l.status = 'pending') desc, l.created_at desc, l.id limit ${limit} offset ${offset}`;

/** Leave requests of one student (parent app). The caller must already have checked the guardian link. */
export const studentLeaves = (tx: Tx, studentId: string) => leaveRows(tx, tx`l.student_id = ${studentId}`, 60, 0);

/** Creates a request for a student and tells the class teacher. The caller must already have checked the guardian link. */
export async function requestLeave(tx: Tx, a: AuthContext, schoolId: string, studentId: string, b: z.infer<typeof leaveBody>) {
  const s = await getSettings(tx, schoolId, ['school.timezone']);
  if (b.fromDate < todayIn(s['school.timezone'])) throw badRequest('Leave cannot start in the past.');
  if (b.toDate < b.fromDate) throw badRequest('The last day cannot be before the first day.');
  if (daysBetween(b.fromDate, b.toDate) >= MAX_DAYS) throw badRequest(`One request can cover at most ${MAX_DAYS} days.`);
  // Lock the student so two parents cannot create overlapping requests at the same moment.
  const [st] = await tx<{ firstName: string; teacherId: string | null }[]>`
    select st.first_name, se.class_teacher_id as teacher_id from students st join sections se on se.id = st.section_id
    where st.id = ${studentId} for update of st`;
  if (!st) throw notFound('Student');
  const [overlap] = await tx`select 1 from leave_requests where student_id = ${studentId} and status in ('pending', 'approved')
    and from_date <= ${b.toDate} and to_date >= ${b.fromDate}`;
  if (overlap) throw conflict('There is already a leave request for some of these days.');
  const [row] = await tx<{ id: string }[]>`
    insert into leave_requests (school_id, student_id, from_date, to_date, reason, requested_by)
    values (${schoolId}, ${studentId}, ${b.fromDate}, ${b.toDate}, ${b.reason}, ${a.userId})
    returning *`;
  if (st.teacherId) {
    await enqueue(tx, schoolId, 'notify', {
      userIds: [st.teacherId], kind: 'leave.requested', title: `Leave request for ${st.firstName}`,
      body: `${b.fromDate} to ${b.toDate} · ${b.reason.slice(0, 100)}`, link: '/leaves',
    });
  }
  return row;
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
    const where = tx`${scopeOf(tx, a)} ${q.status ? tx`and l.status = ${q.status}` : tx``}`;
    const [{ total }] = await tx<{ total: number }[]>`
      select count(*)::int as total from leave_requests l join students st on st.id = l.student_id join sections se on se.id = st.section_id where ${where}`;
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
    const [found] = await tx<{ requestedBy: string | null; firstName: string }[]>`
      select l.requested_by, st.first_name from leave_requests l join students st on st.id = l.student_id join sections se on se.id = st.section_id
      where l.id = ${req.params.id} and ${scopeOf(tx, a)}`;
    if (!found) throw notFound('Leave request');
    const [row] = await tx<{ id: string; fromDate: string; toDate: string }[]>`
      update leave_requests set status = ${decision}, decision_note = ${note || null}, decided_by = ${a.userId}, decided_at = now()
      where id = ${req.params.id} and status = 'pending' returning *`;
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

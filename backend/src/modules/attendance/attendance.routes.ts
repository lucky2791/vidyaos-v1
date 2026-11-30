import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { authOf, can, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, forbidden, notFound } from '../../core/errors.js';
import { addDays, audit, enqueue, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { attendancePercent, editRule } from './attendance.domain.js';
import { visibleSections } from '../students/students.access.js';

const status = z.enum(['P', 'A', 'L', 'H']);

/** Sections the caller may mark: own sections, or all with attendance.mark_any. */
const covers = async (tx: Tx, userId: string, sectionId: string, date: string) =>
  (await tx`select 1 from substitutions where teacher_id = ${userId} and section_id = ${sectionId} and on_date = ${date}`).length > 0;

async function assertSectionAccess(tx: Tx, req: FastifyRequest, sectionId: string, date: string) {
  const a = authOf(req);
  const [s] = await tx<{ classTeacherId: string | null }[]>`select class_teacher_id from sections where id = ${sectionId}`;
  if (!s) throw notFound('Section');
  if (!can(a, 'attendance.mark_any') && s.classTeacherId !== a.userId && !(await covers(tx, a.userId, sectionId, date))) throw forbidden('You can only mark attendance for your own sections.');
}

export const attendanceRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Attendance'];

  app.get('/attendance/sections', {
    preHandler: requirePerm('attendance.read'),
    schema: { tags, summary: 'Sections with marking status for a date (own sections for teachers)', querystring: z.object({ date: isoDate.optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const s = await getSettings(tx, schoolId, ['school.timezone']);
    const date = req.query.date ?? todayIn(s['school.timezone']);
    const mineOnly = !can(a, 'attendance.mark_any');
    const [holiday] = await tx`select name from holidays where date = ${date}`;
    const sections = await tx`
      select se.id, se.name, c.id as class_id, c.name as class_name, u.name as class_teacher_name,
        (select count(*)::int from students st where st.section_id = se.id and st.status = 'active') as total,
        (select count(*)::int from attendance at where at.section_id = se.id and at.date = ${date}) as marked,
        (select count(*)::int from attendance at where at.section_id = se.id and at.date = ${date} and at.status in ('P','L','H')) as present,
        (select count(*)::int from attendance at where at.section_id = se.id and at.date = ${date} and at.status = 'A') as absent
      from sections se join classes c on c.id = se.class_id left join users u on u.id = se.class_teacher_id
      where ${mineOnly ? tx`(se.class_teacher_id = ${a.userId} or se.id in (select section_id from substitutions where teacher_id = ${a.userId} and on_date = ${date}))` : tx`true`}
      order by c.grade, se.name`;
    return { date, holiday: holiday?.name ?? null, sections };
  }));

  app.get('/attendance/roster', {
    preHandler: requirePerm('attendance.read'),
    schema: { tags, summary: 'Students of a section with their status on a date', querystring: z.object({ sectionId: z.string().uuid(), date: isoDate.optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const s = await getSettings(tx, schoolId, ['school.timezone', 'attendance.edit_window_days']);
    const today = todayIn(s['school.timezone']);
    const date = req.query.date ?? today;
    const [section] = await tx`select se.id, se.name, c.name as class_name, se.class_teacher_id from sections se join classes c on c.id = se.class_id where se.id = ${req.query.sectionId} and ${visibleSections(tx, a)}`;
    if (!section) throw notFound('Section');
    const ownSection = section.classTeacherId === a.userId || (await covers(tx, a.userId, section.id, date));
    const rule = editRule(date, today, s['attendance.edit_window_days'], can(a, 'attendance.mark_any'));
    const canEdit = rule.ok && (can(a, 'attendance.mark_any') || (ownSection && can(a, 'attendance.mark')));
    const [holiday] = await tx`select name from holidays where date = ${date}`;
    const students = await tx`
      select st.id, st.first_name, st.last_name, st.roll_no, st.admission_no, st.gender, at.status, at.remark, at.marked_at,
        (select reason from leave_requests l where l.student_id = st.id and l.status = 'approved' and ${date} between l.from_date and l.to_date limit 1) as leave_reason
      from students st left join attendance at on at.student_id = st.id and at.date = ${date}
      where st.section_id = ${req.query.sectionId} and st.status = 'active'
      order by st.roll_no nulls last, st.first_name`;
    return {
      date, today, section: { id: section.id, name: section.name, className: section.className },
      holiday: holiday?.name ?? null, canEdit, editBlockedReason: canEdit ? null : rule.reason ?? 'Only the class teacher can mark this section.',
      students,
    };
  }));

  app.put('/attendance', {
    preHandler: requirePerm('attendance.mark', 'attendance.mark_any'),
    schema: {
      tags, summary: 'Save attendance for a section and date. Idempotent per opId (safe to retry from offline queue).',
      body: z.object({
        sectionId: z.string().uuid(),
        date: isoDate,
        opId: z.string().max(80).optional(),
        entries: z.array(z.object({ studentId: z.string().uuid(), status, remark: z.string().max(120).nullable().optional() })).min(1).max(200),
      }),
    },
  }, async (req) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const { sectionId, date, entries, opId } = req.body;
    return withTenant(req, async (tx) => {
      if (opId) {
        const [done] = await tx`select 1 from attendance where client_op_id = ${opId} limit 1`;
        if (done) return { saved: entries.length, newlyAbsent: 0, duplicate: true };
      }
      await assertSectionAccess(tx, req, sectionId, date);
      const s = await getSettings(tx, schoolId, ['school.timezone', 'attendance.edit_window_days', 'attendance.notify_parent_on_absent']);
      const rule = editRule(date, todayIn(s['school.timezone']), s['attendance.edit_window_days'], can(a, 'attendance.mark_any'));
      if (!rule.ok) throw forbidden(rule.reason);
      const [holiday] = await tx`select name from holidays where date = ${date}`;
      if (holiday) throw badRequest(`${date} is a holiday (${holiday.name}).`);

      const ids = entries.map((e) => e.studentId);
      const inSection = await tx<{ id: string }[]>`select id from students where id in ${tx(ids)} and section_id = ${sectionId} and status = 'active'`;
      if (inSection.length !== new Set(ids).size) throw badRequest('Some students do not belong to this section.');

      const before = await tx<{ studentId: string; status: string }[]>`select student_id, status from attendance where student_id in ${tx(ids)} and date = ${date}`;
      const prev = new Map(before.map((r) => [r.studentId, r.status]));

      const rows = entries.map((e) => ({
        school_id: schoolId, student_id: e.studentId, section_id: sectionId, date, status: e.status,
        remark: e.remark ?? null, marked_by: a.userId, client_op_id: opId ?? null,
      }));
      await tx`
        insert into attendance ${tx(rows as any, 'school_id', 'student_id', 'section_id', 'date', 'status', 'remark', 'marked_by', 'client_op_id')}
        on conflict (student_id, date) do update set status = excluded.status, remark = excluded.remark,
          marked_by = excluded.marked_by, marked_at = now(), client_op_id = excluded.client_op_id, section_id = excluded.section_id`;

      const newlyAbsent = entries.filter((e) => e.status === 'A' && prev.get(e.studentId) !== 'A').map((e) => e.studentId);
      if (newlyAbsent.length && s['attendance.notify_parent_on_absent']) {
        await enqueue(tx, schoolId, 'attendance.absent', { date, studentIds: newlyAbsent });
      }
      await audit(tx, req, { schoolId, userId: a.userId, action: 'attendance.saved', entity: 'section', entityId: sectionId, meta: { date, count: entries.length, absent: entries.filter((e) => e.status === 'A').length } });
      return { saved: entries.length, newlyAbsent: newlyAbsent.length, duplicate: false };
    });
  });

  app.get('/attendance/trend', {
    preHandler: requirePerm('attendance.read'),
    schema: { tags, summary: 'Daily attendance % for a period (whole school, class or section)', querystring: z.object({ days: z.coerce.number().int().min(7).max(120).default(30), classId: z.string().uuid().optional(), sectionId: z.string().uuid().optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const s = await getSettings(tx, schoolOf(req), ['school.timezone']);
    const to = todayIn(s['school.timezone']);
    const from = addDays(to, -req.query.days + 1);
    return tx`
      select a.date, count(*)::int as marked,
        count(*) filter (where a.status in ('P','L','H'))::int as present,
        round(100.0 * count(*) filter (where a.status in ('P','L','H')) / nullif(count(*), 0), 1) as percent
      from attendance a join students st on st.id = a.student_id
      where a.date between ${from} and ${to} and ${visibleSections(tx, authOf(req), 'a.section_id')}
        ${req.query.classId ? tx`and st.class_id = ${req.query.classId}` : tx``}
        ${req.query.sectionId ? tx`and a.section_id = ${req.query.sectionId}` : tx``}
      group by a.date order by a.date`;
  }));

  app.get('/attendance/students/:id', {
    preHandler: requirePerm('attendance.read'),
    schema: { tags, summary: 'Calendar of one student for a month', params: z.object({ id: z.string().uuid() }), querystring: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const [seen] = await tx`select 1 from students st join sections se on se.id = st.section_id where st.id = ${req.params.id} and ${visibleSections(tx, authOf(req))}`;
    if (!seen) throw notFound('Student');
    return studentMonth(tx, schoolOf(req), req.params.id, req.query.month);
  }));
};

/** Month calendar + summary for one student (shared with the parent app). */
export async function studentMonth(tx: Tx, schoolId: string, studentId: string, month: string) {
  const from = `${month}-01`;
  const to = addDays(addDays(from, 32).slice(0, 8) + '01', -1);
  const s = await getSettings(tx, schoolId, ['attendance.count_late_as_present', 'attendance.low_threshold_percent']);
  const days = await tx<{ date: string; status: string; remark: string | null }[]>`
    select date, status, remark from attendance where student_id = ${studentId} and date between ${from} and ${to} order by date`;
  const holidays = await tx`select date, name from holidays where date between ${from} and ${to} order by date`;
  const [y] = await tx<any[]>`
    select count(*)::int as days, count(*) filter (where status='P')::int as present, count(*) filter (where status='A')::int as absent,
           count(*) filter (where status='L')::int as late, count(*) filter (where status='H')::int as half_day
    from attendance a join academic_years y on y.is_current and a.date between y.starts_on and y.ends_on where a.student_id = ${studentId}`;
  const count = (st: string) => days.filter((d) => d.status === st).length;
  const monthCounts = { days: days.length, present: count('P'), absent: count('A'), late: count('L'), halfDay: count('H') };
  return {
    month, from, to, days, holidays,
    monthSummary: { ...monthCounts, percent: attendancePercent(monthCounts, s['attendance.count_late_as_present']) },
    yearSummary: { ...y, percent: attendancePercent(y, s['attendance.count_late_as_present']) },
    lowThreshold: s['attendance.low_threshold_percent'],
  };
}

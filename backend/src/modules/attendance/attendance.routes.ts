import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { authOf, can, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, forbidden, notFound } from '../../core/errors.js';
import { addDays, audit, enqueue, isoDate, isoMonth, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { attendancePercent, editRule } from './attendance.domain.js';
import { visibleSections } from '../students/students.access.js';
import { and, asc, between, count, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { attendance, classes, holidays, leaveRequests, sections, students, substitutions, users } from '../../db/schema.js';
import { yearAttendance } from '../students/students.service.js';

const status = z.enum(['P', 'A', 'L', 'H']);

/** Sections the caller may mark: own sections, or all with attendance.mark_any. */
const covers = async (tx: Tx, userId: string, sectionId: string, date: string) =>
  (await orm(tx).$count(substitutions, and(eq(substitutions.teacherId, userId), eq(substitutions.sectionId, sectionId), eq(substitutions.onDate, date)))) > 0;

async function assertSectionAccess(tx: Tx, req: FastifyRequest, sectionId: string, date: string) {
  const a = authOf(req);
  const [s] = await orm(tx).select({ classTeacherId: sections.classTeacherId }).from(sections).where(eq(sections.id, sectionId));
  if (!s) throw notFound('Section');
  if (!can(a, 'attendance.mark_any') && s.classTeacherId !== a.userId && !(await covers(tx, a.userId, sectionId, date))) throw forbidden('You can only mark attendance for your own sections.');
}

const holidayOn = (tx: Tx, date: string) => orm(tx).select({ name: holidays.name }).from(holidays).where(eq(holidays.date, date));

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
    const [holiday] = await holidayOn(tx, date);
    const q = orm(tx);
    const inClass = (where?: SQL) => sql<number>`${q.select({ n: count() }).from(attendance).where(and(eq(attendance.sectionId, sections.id), eq(attendance.date, date), where))}`.mapWith(Number);
    const mine = or(eq(sections.classTeacherId, a.userId), inArray(sections.id,
      q.select({ id: substitutions.sectionId }).from(substitutions).where(and(eq(substitutions.teacherId, a.userId), eq(substitutions.onDate, date)))));
    const rows = await q.select({
      id: sections.id, name: sections.name, classId: sql<string>`${classes.id}`, className: sql<string>`${classes.name}`, classTeacherName: users.name,
      total: sql<number>`${q.select({ n: count() }).from(students).where(and(eq(students.sectionId, sections.id), eq(students.status, 'active')))}`.mapWith(Number),
      marked: inClass(),
      present: inClass(inArray(attendance.status, ['P', 'L', 'H'])),
      absent: inClass(eq(attendance.status, 'A')),
    }).from(sections)
      .innerJoin(classes, eq(classes.id, sections.classId))
      .leftJoin(users, eq(users.id, sections.classTeacherId))
      .where(mineOnly ? mine : undefined)
      .orderBy(asc(classes.grade), asc(sections.name));
    return { date, holiday: holiday?.name ?? null, sections: rows };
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
    const q = orm(tx);
    const [section] = await q.select({ id: sections.id, name: sections.name, className: sql<string>`${classes.name}`, classTeacherId: sections.classTeacherId })
      .from(sections).innerJoin(classes, eq(classes.id, sections.classId))
      .where(and(eq(sections.id, req.query.sectionId), visibleSections(tx, a)));
    if (!section) throw notFound('Section');
    const ownSection = section.classTeacherId === a.userId || (await covers(tx, a.userId, section.id, date));
    const rule = editRule(date, today, s['attendance.edit_window_days'], can(a, 'attendance.mark_any'));
    const canEdit = rule.ok && (can(a, 'attendance.mark_any') || (ownSection && can(a, 'attendance.mark')));
    const [holiday] = await holidayOn(tx, date);
    const leave = q.select({ reason: leaveRequests.reason }).from(leaveRequests).where(and(
      eq(leaveRequests.studentId, students.id), eq(leaveRequests.status, 'approved'), sql`${date} between ${leaveRequests.fromDate} and ${leaveRequests.toDate}`)).limit(1);
    const pupils = await q.select({
      id: students.id, firstName: students.firstName, lastName: students.lastName, rollNo: students.rollNo, admissionNo: students.admissionNo,
      gender: students.gender, status: attendance.status, remark: attendance.remark, markedAt: attendance.markedAt,
      byMachine: sql<boolean>`coalesce(${attendance.clientOpId} like 'machine:%', false)`,
      leaveReason: sql<string | null>`${leave}`,
    }).from(students)
      .leftJoin(attendance, and(eq(attendance.studentId, students.id), eq(attendance.date, date)))
      .where(and(eq(students.sectionId, req.query.sectionId), eq(students.status, 'active')))
      .orderBy(sql`${students.rollNo} nulls last`, asc(students.firstName));
    return {
      date, today, section: { id: section.id, name: section.name, className: section.className },
      holiday: holiday?.name ?? null, canEdit, editBlockedReason: canEdit ? null : rule.reason ?? 'Only the class teacher can mark this section.',
      students: pupils,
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
        const [done] = await orm(tx).select({ id: attendance.id }).from(attendance).where(eq(attendance.clientOpId, opId)).limit(1);
        if (done) return { saved: entries.length, newlyAbsent: 0, duplicate: true };
      }
      await assertSectionAccess(tx, req, sectionId, date);
      const s = await getSettings(tx, schoolId, ['school.timezone', 'attendance.edit_window_days', 'attendance.notify_parent_on_absent']);
      const rule = editRule(date, todayIn(s['school.timezone']), s['attendance.edit_window_days'], can(a, 'attendance.mark_any'));
      if (!rule.ok) throw forbidden(rule.reason);
      const [holiday] = await holidayOn(tx, date);
      if (holiday) throw badRequest(`${date} is a holiday (${holiday.name}).`);

      const ids = entries.map((e) => e.studentId);
      const q = orm(tx);
      const inSection = await q.select({ id: students.id }).from(students)
        .where(and(inArray(students.id, ids), eq(students.sectionId, sectionId), eq(students.status, 'active')));
      if (inSection.length !== new Set(ids).size) throw badRequest('Some students do not belong to this section.');

      const before = await q.select({ studentId: attendance.studentId, status: attendance.status }).from(attendance)
        .where(and(inArray(attendance.studentId, ids), eq(attendance.date, date)));
      const prev = new Map(before.map((r) => [r.studentId, r.status]));

      await q.insert(attendance).values(entries.map((e) => ({
        schoolId, studentId: e.studentId, sectionId, date, status: e.status, remark: e.remark ?? null, markedBy: a.userId, clientOpId: opId ?? null,
      }))).onConflictDoUpdate({
        target: [attendance.studentId, attendance.date],
        set: {
          status: sql`excluded.status`, remark: sql`excluded.remark`, markedBy: sql`excluded.marked_by`, markedAt: sql`now()`,
          clientOpId: sql`excluded.client_op_id`, sectionId: sql`excluded.section_id`,
        },
      });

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
    const attended = sql`count(*) filter (where ${attendance.status} in ('P','L','H'))`;
    return orm(tx).select({
      date: attendance.date, marked: sql<number>`count(*)::int`, present: sql<number>`${attended}::int`,
      percent: sql<number>`round(100.0 * ${attended} / nullif(count(*), 0), 1)`,
    }).from(attendance).innerJoin(students, eq(students.id, attendance.studentId))
      .where(and(
        between(attendance.date, from, to),
        visibleSections(tx, authOf(req), attendance.sectionId),
        req.query.classId ? eq(students.classId, req.query.classId) : undefined,
        req.query.sectionId ? eq(attendance.sectionId, req.query.sectionId) : undefined,
      ))
      .groupBy(attendance.date).orderBy(asc(attendance.date));
  }));

  app.get('/attendance/students/:id', {
    preHandler: requirePerm('attendance.read'),
    schema: { tags, summary: 'Calendar of one student for a month', params: z.object({ id: z.string().uuid() }), querystring: z.object({ month: isoMonth }) },
  }, async (req) => withTenant(req, async (tx) => {
    const [seen] = await orm(tx).select({ id: students.id }).from(students).innerJoin(sections, eq(sections.id, students.sectionId))
      .where(and(eq(students.id, req.params.id), visibleSections(tx, authOf(req))));
    if (!seen) throw notFound('Student');
    return studentMonth(tx, schoolOf(req), req.params.id, req.query.month);
  }));
};

/** Month calendar + summary for one student (shared with the parent app). */
export async function studentMonth(tx: Tx, schoolId: string, studentId: string, month: string) {
  const from = `${month}-01`;
  const to = addDays(addDays(from, 32).slice(0, 8) + '01', -1);
  const s = await getSettings(tx, schoolId, ['attendance.count_late_as_present', 'attendance.low_threshold_percent']);
  const q = orm(tx);
  const days = await q.select({ date: attendance.date, status: attendance.status, remark: attendance.remark }).from(attendance)
    .where(and(eq(attendance.studentId, studentId), between(attendance.date, from, to))).orderBy(asc(attendance.date));
  const closed = await q.select({ date: holidays.date, name: holidays.name }).from(holidays).where(between(holidays.date, from, to)).orderBy(asc(holidays.date));
  const y = await yearAttendance(tx, studentId);
  const count = (st: string) => days.filter((d) => d.status === st).length;
  const monthCounts = { days: days.length, present: count('P'), absent: count('A'), late: count('L'), halfDay: count('H') };
  return {
    month, from, to, days, holidays: closed,
    monthSummary: { ...monthCounts, percent: attendancePercent(monthCounts, s['attendance.count_late_as_present']) },
    yearSummary: { ...y, percent: attendancePercent(y, s['attendance.count_late_as_present']) },
    lowThreshold: s['attendance.low_threshold_percent'],
  };
}

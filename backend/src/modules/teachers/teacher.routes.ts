import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { assertStaff } from '../../core/ownership.js';
import { audit, enqueue, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, arrayContains, asc, desc, eq, ne, notExists, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { circularReads, circulars, classes, examRemarks, exams, roles, sections, studentNotes, students, substitutions, timetableEntries, timetablePeriods, users } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
const section = z.object({ sectionId: z.string().uuid() });
const sectionLabel = sql<string>`${classes.name} || '-' || ${sections.name}`;

/** The class teacher of the section, or someone with the school-wide permission given. */
async function headOf(tx: Tx, a: AuthContext, sectionId: string, orPerm: string) {
  const [s] = await orm(tx).select({ classTeacherId: sections.classTeacherId, label: sectionLabel })
    .from(sections).innerJoin(classes, eq(classes.id, sections.classId)).where(eq(sections.id, sectionId));
  if (!s) throw notFound('Section');
  if (s.classTeacherId !== a.userId && !a.permissions.has(orPerm)) throw forbidden('Only the class teacher can do this.');
  return s;
}

const sectionOfStudent = async (tx: Tx, studentId: string) => {
  const [s] = await orm(tx).select({ sectionId: students.sectionId }).from(students).where(eq(students.id, studentId));
  if (!s) throw notFound('Student');
  return s.sectionId;
};

export const teacherRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Teachers'];

  app.get('/teacher/sections', { schema: { tags, summary: 'Sections I am class teacher of' } },
    async (req) => withTenant(req, (tx) => orm(tx).select({ id: sections.id, label: sectionLabel })
      .from(sections).innerJoin(classes, eq(classes.id, sections.classId))
      .where(eq(sections.classTeacherId, authOf(req).userId)).orderBy(asc(classes.grade), asc(sections.name))));

  // ── A notice to the parents of my section ───────────────────────────────
  app.post('/teacher/notices', {
    preHandler: requirePerm('attendance.mark', 'circulars.write'),
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    schema: { tags, summary: 'Send a notice to the parents of one section (its class teacher)', body: section.extend({ title: z.string().trim().min(3).max(140), body: z.string().trim().min(3).max(4000), priority: z.enum(['normal', 'important']).default('normal') }) },
  }, async (req, reply) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      const s = await headOf(tx, a, b.sectionId, 'circulars.write');
      const q = orm(tx);
      const [c] = await q.insert(circulars)
        .values({ schoolId, title: b.title, body: b.body, audience: 'sections', sectionIds: [b.sectionId], priority: b.priority, createdBy: a.userId })
        .returning({ id: circulars.id });
      await q.insert(circularReads).values({ circularId: c!.id, userId: a.userId, schoolId });
      await enqueue(tx, schoolId, 'circular.published', { circularId: c!.id });
      await audit(tx, req, { schoolId, userId: a.userId, action: 'circular.published', entity: 'circular', entityId: c!.id, meta: { audience: 'sections', section: s.label } });
      return c!;
    });
    return reply.status(201).send(row);
  });

  // ── Report card remarks ─────────────────────────────────────────────────
  app.get('/teacher/exams/:id/remarks', { preHandler: requirePerm('marks.enter', 'exams.manage'), schema: { tags, summary: 'Remarks of a section for one exam', params: id, querystring: section } },
    async (req) => withTenant(req, async (tx) => {
      await headOf(tx, authOf(req), req.query.sectionId, 'exams.manage');
      return orm(tx).select({
        studentId: students.id, firstName: students.firstName, lastName: students.lastName, rollNo: students.rollNo,
        remark: sql<string>`coalesce(${examRemarks.remark}, '')`,
      }).from(students)
        .leftJoin(examRemarks, and(eq(examRemarks.studentId, students.id), eq(examRemarks.examId, req.params.id)))
        .where(and(eq(students.sectionId, req.query.sectionId), eq(students.status, 'active')))
        .orderBy(sql`${students.rollNo} nulls last`, asc(students.firstName));
    }));

  app.put('/teacher/exams/:id/remarks', {
    preHandler: requirePerm('marks.enter', 'exams.manage'),
    schema: { tags, summary: 'Save remarks (an empty remark removes it)', params: id, body: section.extend({ remarks: z.array(z.object({ studentId: z.string().uuid(), remark: z.string().trim().max(200) })).min(1).max(200) }) },
  }, async (req) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      await headOf(tx, a, req.body.sectionId, 'exams.manage');
      const q = orm(tx);
      const [exam] = await q.select({ id: exams.id }).from(exams).where(eq(exams.id, req.params.id));
      if (!exam) throw notFound('Exam');
      const inSection = new Set((await q.select({ id: students.id }).from(students).where(eq(students.sectionId, req.body.sectionId))).map((s) => s.id));
      for (const r of req.body.remarks) {
        if (!inSection.has(r.studentId)) throw badRequest('Some students do not belong to this section.');
        const entry = { remark: r.remark, enteredBy: a.userId };
        if (!r.remark) await q.delete(examRemarks).where(and(eq(examRemarks.examId, req.params.id), eq(examRemarks.studentId, r.studentId)));
        else await q.insert(examRemarks).values({ examId: req.params.id, studentId: r.studentId, schoolId, ...entry })
          .onConflictDoUpdate({ target: [examRemarks.examId, examRemarks.studentId], set: entry });
      }
      return { saved: req.body.remarks.length };
    });
  });

  // ── Notes about a student, for staff only ───────────────────────────────
  app.get('/teacher/students/:id/notes', { preHandler: requirePerm('students.read'), schema: { tags, summary: 'Notes about a student (class teacher, principal, administrator)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      await headOf(tx, authOf(req), await sectionOfStudent(tx, req.params.id), 'attendance.mark_any');
      return orm(tx).select({ id: studentNotes.id, body: studentNotes.body, createdAt: studentNotes.createdAt, author: users.name })
        .from(studentNotes).leftJoin(users, eq(users.id, studentNotes.createdBy))
        .where(eq(studentNotes.studentId, req.params.id)).orderBy(desc(studentNotes.createdAt)).limit(100);
    }));

  app.post('/teacher/students/:id/notes', { preHandler: requirePerm('students.read'), schema: { tags, summary: 'Add a note', params: id, body: z.object({ body: z.string().trim().min(3).max(1000) }) } },
    async (req, reply) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        await headOf(tx, a, await sectionOfStudent(tx, req.params.id), 'attendance.mark_any');
        const [n] = await orm(tx).insert(studentNotes).values({ schoolId, studentId: req.params.id, body: req.body.body, createdBy: a.userId }).returning({ id: studentNotes.id });
        return n!;
      });
      return reply.status(201).send(row);
    });

  // ── Substitutes ─────────────────────────────────────────────────────────
  app.get('/teacher/substitutions', { preHandler: requirePerm('timetable.manage', 'attendance.mark'), schema: { tags, summary: 'Substitutions of a day; teachers see their own', querystring: z.object({ date: isoDate.optional() }) } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const s = await getSettings(tx, schoolOf(req), ['school.timezone']);
      const date = req.query.date ?? todayIn(s['school.timezone']);
      const manage = a.permissions.has('timetable.manage');
      const items = await orm(tx).select({
        id: substitutions.id, periodId: substitutions.periodId, period: timetablePeriods.label, sectionId: substitutions.sectionId,
        sectionLabel, teacherId: substitutions.teacherId, teacherName: users.name,
      }).from(substitutions)
        .innerJoin(timetablePeriods, eq(timetablePeriods.id, substitutions.periodId))
        .innerJoin(sections, eq(sections.id, substitutions.sectionId))
        .innerJoin(classes, eq(classes.id, sections.classId))
        .innerJoin(users, eq(users.id, substitutions.teacherId))
        .where(and(eq(substitutions.onDate, date), manage ? undefined : eq(substitutions.teacherId, a.userId)))
        .orderBy(asc(timetablePeriods.number), asc(classes.grade));
      return { date, canManage: manage, items };
    }));

  app.get('/teacher/absent-periods', { preHandler: requirePerm('timetable.manage'), schema: { tags, summary: 'The periods of one teacher on a date, and who is free in each', querystring: z.object({ teacherId: z.string().uuid(), date: isoDate }) } },
    async (req) => withTenant(req, async (tx) => {
      const { teacherId, date } = req.query;
      const day = new Date(`${date}T00:00:00Z`).getUTCDay();
      const q = orm(tx);
      const periods = await q.select({
        periodId: timetableEntries.periodId, period: timetablePeriods.label, sectionId: timetableEntries.sectionId, sectionLabel, subject: timetableEntries.subject,
      }).from(timetableEntries)
        .innerJoin(timetablePeriods, eq(timetablePeriods.id, timetableEntries.periodId))
        .innerJoin(sections, eq(sections.id, timetableEntries.sectionId))
        .innerJoin(classes, eq(classes.id, sections.classId))
        .where(and(eq(timetableEntries.teacherId, teacherId), eq(timetableEntries.day, day)))
        .orderBy(asc(timetablePeriods.number));
      const out = [];
      for (const p of periods) {
        const teaching = q.select({ one: sql`1` }).from(timetableEntries)
          .where(and(eq(timetableEntries.teacherId, users.id), eq(timetableEntries.day, day), eq(timetableEntries.periodId, p.periodId)));
        const covering = q.select({ one: sql`1` }).from(substitutions)
          .where(and(eq(substitutions.teacherId, users.id), eq(substitutions.onDate, date), eq(substitutions.periodId, p.periodId)));
        const free = await q.select({ id: users.id, name: users.name }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
          .where(and(eq(users.status, 'active'), arrayContains(roles.permissions, ['attendance.mark']), ne(users.id, teacherId), notExists(teaching), notExists(covering)))
          .orderBy(asc(users.name)).limit(40);
        out.push({ ...p, free });
      }
      return out;
    }));

  app.post('/teacher/substitutions', {
    preHandler: requirePerm('timetable.manage'),
    schema: { tags, summary: 'Ask a teacher to take a period; they may also mark that section\'s attendance that day', body: z.object({ date: isoDate, periodId: z.string().uuid(), sectionId: z.string().uuid(), teacherId: z.string().uuid() }) },
  }, async (req, reply) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      await assertStaff(tx, b.teacherId, 'Teacher');
      const q = orm(tx);
      const [info] = await q.select({ period: timetablePeriods.label, label: sectionLabel }).from(timetablePeriods)
        .innerJoin(sections, eq(sections.id, b.sectionId))
        .innerJoin(classes, eq(classes.id, sections.classId))
        .where(eq(timetablePeriods.id, b.periodId));
      if (!info) throw notFound('Period or section');
      const day = new Date(`${b.date}T00:00:00Z`).getUTCDay();
      const [busy] = await q.select({ one: sql`1` }).from(timetableEntries)
        .where(and(eq(timetableEntries.teacherId, b.teacherId), eq(timetableEntries.day, day), eq(timetableEntries.periodId, b.periodId)))
        .unionAll(q.select({ one: sql`1` }).from(substitutions).where(and(
          eq(substitutions.teacherId, b.teacherId), eq(substitutions.onDate, b.date), eq(substitutions.periodId, b.periodId), ne(substitutions.sectionId, b.sectionId))));
      if (busy) throw conflict('This teacher already has a class in that period.');
      const [x] = await q.insert(substitutions)
        .values({ schoolId, onDate: b.date, periodId: b.periodId, sectionId: b.sectionId, teacherId: b.teacherId, createdBy: a.userId })
        .onConflictDoUpdate({ target: [substitutions.onDate, substitutions.periodId, substitutions.sectionId], set: { teacherId: b.teacherId } })
        .returning({ id: substitutions.id });
      await enqueue(tx, schoolId, 'notify', { userIds: [b.teacherId], kind: 'substitution', title: `Substitute class on ${b.date}`, body: `${info.period}: ${info.label}`, link: '/timetable' });
      return x!;
    });
    return reply.status(201).send(row);
  });

  app.delete('/teacher/substitutions/:id', { preHandler: requirePerm('timetable.manage'), schema: { tags, summary: 'Remove a substitution', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [gone] = await orm(tx).delete(substitutions).where(eq(substitutions.id, req.params.id)).returning({ id: substitutions.id });
      if (!gone) throw notFound('Substitution');
      return { ok: true };
    }));
};

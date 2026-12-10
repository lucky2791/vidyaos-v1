import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext as Auth } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { orm, report } from '../../core/orm.js';
import { audit, enqueue, isoDate } from '../../core/util.js';
import { gradeFor, percentOf, rulesFor, type Grading } from '../exams/grading.domain.js';
import { currentGrading } from '../exams/exams.routes.js';
import {
  classes,  academicYears, doubts, guardians, observations, promotionDecisions, remedialGroups, remedialMembers, sections, students, users,
} from '../../db/schema.js';

const uuid = z.string().uuid();
const id = z.object({ id: uuid });

/** Tell a student's guardians something. */
async function tellGuardians(tx: Tx, schoolId: string, studentId: string, kind: string, title: string, body: string, link = '/home') {
  const g = await orm(tx).select({ userId: guardians.userId }).from(guardians).where(eq(guardians.studentId, studentId));
  const userIds = g.map((x) => x.userId).filter((u): u is string => !!u);
  if (userIds.length) await enqueue(tx, schoolId, 'notify', { userIds, kind, title, body, link });
}

/** Exam managers see every section; a teacher sees the section they are class teacher of or teach in the timetable. */
export async function teachesSection(tx: Tx, a: Auth, sectionId: string, subject?: string) {
  const [s] = await orm(tx).select({ id: sections.id, teacher: sections.classTeacherId }).from(sections).where(eq(sections.id, sectionId));
  if (!s) return false;
  if (a.permissions.has('exams.manage') || s.teacher === a.userId) return true;
  const [t] = await report<{ n: number }>(tx, sql`select count(*)::int as n from timetable_entries where section_id = ${sectionId} and teacher_id = ${a.userId}
    ${subject ? sql`and lower(subject) = lower(${subject})` : sql``}`);
  return (t?.n ?? 0) > 0;
}

// ── Doubts (parents ask on the child's behalf; see parent.routes) ──
export async function askDoubt(tx: Tx, schoolId: string, userId: string, studentId: string, subject: string, question: string) {
  const [d] = await orm(tx).insert(doubts).values({ schoolId, studentId, askedBy: userId, subject, question }).returning();
  return d!;
}

export const childDoubts = (tx: Tx, studentId: string) =>
  orm(tx).select({ id: doubts.id, subject: doubts.subject, question: doubts.question, status: doubts.status, answer: doubts.answer, createdAt: doubts.createdAt, answeredAt: doubts.answeredAt })
    .from(doubts).where(eq(doubts.studentId, studentId)).orderBy(desc(doubts.createdAt)).limit(50);

// ── Promotion rules ──
const MIN_ATTENDANCE = 75;
const REVIEW_ATTENDANCE = 85;

export const promotionSuggestion = (failed: number, attendance: number | null): 'promote' | 'review' | 'hold' =>
  failed >= 3 || (attendance !== null && attendance < MIN_ATTENDANCE) ? 'hold'
    : failed >= 1 || (attendance !== null && attendance < REVIEW_ATTENDANCE) ? 'review' : 'promote';

const AREAS = ['planning', 'delivery', 'engagement', 'assessment', 'management'] as const;

export const academicRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Academics'];
  const marks = requirePerm('marks.enter', 'exams.manage');

  app.get('/academic/sections', { preHandler: marks, schema: { tags, summary: 'Sections I can work with: all for exam managers, otherwise those I teach' } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      return report<{ id: string; label: string }>(tx, sql`
        select s.id, c.name || '-' || s.name as label from sections s join classes c on c.id = s.class_id
        ${a.permissions.has('exams.manage') ? sql`` : sql`where s.class_teacher_id = ${a.userId} or exists (select 1 from timetable_entries te where te.section_id = s.id and te.teacher_id = ${a.userId})`}
        order by c.grade, s.name`);
    }));

  app.get('/academic/staff', { preHandler: requirePerm('observation.manage'), schema: { tags, summary: 'Active staff to observe' } },
    async (req) => withTenant(req, (tx) => report<{ id: string; name: string }>(tx, sql`
      select u.id, u.name from users u where u.status = 'active' and not u.is_platform_admin and u.id <> ${authOf(req).userId}
        and not exists (select 1 from guardians g where g.user_id = u.id) order by u.name, u.id`)));

  // ── Remedial groups ─────────────────────────────────────────────────────────
  app.get('/academic/remedial/suggest', { preHandler: marks, schema: { tags, summary: 'Students below the line in the latest published paper of a subject', querystring: z.object({
    sectionId: uuid, subject: z.string().trim().min(2).max(60), threshold: z.coerce.number().int().min(1).max(100).default(40) }) } },
  async (req) => withTenant(req, async (tx) => {
    const { sectionId, subject, threshold } = req.query;
    if (!(await teachesSection(tx, authOf(req), sectionId, subject))) throw notFound('Section');
    const rows = await report<{ exam: string; paperId: string; maxMarks: number; studentId: string; firstName: string; lastName: string; marks: string | null }>(tx, sql`
      with latest as (
        select p.id as paper_id, e.name as exam, p.max_marks from exam_papers p
        join exams e on e.id = p.exam_id and e.status = 'published'
        join sections s on s.class_id = p.class_id and s.id = ${sectionId}
        where lower(p.subject) = lower(${subject}) order by e.published_at desc nulls last, e.id limit 1)
      select l.exam, l.paper_id, l.max_marks, st.id as student_id, st.first_name, st.last_name, m.marks
      from latest l join students st on st.section_id = ${sectionId} and st.status = 'active'
      left join exam_marks m on m.paper_id = l.paper_id and m.student_id = st.id and not m.absent
      order by st.first_name, st.id`);
    const items = rows.filter((r) => r.marks !== null).map((r) => ({
      studentId: r.studentId, name: `${r.firstName} ${r.lastName}`.trim(), marks: Number(r.marks), maxMarks: r.maxMarks,
      percent: Math.round((1000 * Number(r.marks)) / r.maxMarks) / 10,
    })).filter((r) => r.percent < threshold).sort((a, b) => a.percent - b.percent);
    return { exam: rows[0]?.exam ?? null, threshold, items };
  }));

  app.post('/academic/remedial', { preHandler: marks, schema: { tags, summary: 'Make a support group; the parents are told', body: z.object({
    name: z.string().trim().min(3).max(80), subject: z.string().trim().min(2).max(60), sectionId: uuid, threshold: z.number().int().min(1).max(100).default(40),
    meets: z.string().trim().max(80).default(''), studentIds: z.array(uuid).min(1).max(40) }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    const out = await withTenant(req, async (tx) => {
      if (!(await teachesSection(tx, authOf(req), b.sectionId, b.subject))) throw notFound('Section');
      const ids = [...new Set(b.studentIds)];
      const found = await orm(tx).select({ id: students.id, firstName: students.firstName }).from(students)
        .where(and(inArray(students.id, ids), eq(students.sectionId, b.sectionId), eq(students.status, 'active')));
      if (found.length !== ids.length) throw badRequest('Every student must be an active student of this section.');
      const [g] = await orm(tx).insert(remedialGroups).values({ schoolId, name: b.name, subject: b.subject, sectionId: b.sectionId, threshold: b.threshold, meets: b.meets, createdBy: authOf(req).userId }).returning();
      await orm(tx).insert(remedialMembers).values(found.map((s) => ({ groupId: g!.id, studentId: s.id, schoolId })));
      for (const s of found) {
        await tellGuardians(tx, schoolId, s.id, 'remedial', `${s.firstName} has extra help in ${b.subject}`,
          `${b.name}${b.meets ? `, ${b.meets}` : ''}. It is support to help your child catch up; the class teacher will tell you more.`);
      }
      return { id: g!.id, members: found.length };
    });
    return reply.status(201).send(out);
  });

  app.get('/academic/remedial', { preHandler: marks, schema: { tags, summary: 'Support groups (all for exam managers, otherwise mine)' } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      return report(tx, sql`
        select g.id, g.name, g.subject, g.meets, g.threshold, g.created_at as "createdAt",
               (select count(*)::int from remedial_members m where m.group_id = g.id) as members
        from remedial_groups g ${a.permissions.has('exams.manage') ? sql`` : sql`where g.created_by = ${a.userId}`}
        order by g.created_at desc, g.id limit 100`);
    }));

  app.get('/academic/remedial/:id', { preHandler: marks, schema: { tags, summary: 'One support group with its students', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [g] = await orm(tx).select().from(remedialGroups).where(eq(remedialGroups.id, req.params.id));
      if (!g || !(await teachesSection(tx, authOf(req), g.sectionId, g.subject))) throw notFound('Support group');
      const members = await orm(tx).select({ studentId: students.id, firstName: students.firstName, lastName: students.lastName }).from(remedialMembers)
        .innerJoin(students, eq(students.id, remedialMembers.studentId)).where(eq(remedialMembers.groupId, g.id)).orderBy(asc(students.firstName), asc(students.id));
      return { ...g, members };
    }));

  app.delete('/academic/remedial/:id/members/:studentId', { preHandler: marks, schema: { tags, summary: 'Take a student out of a group', params: id.extend({ studentId: uuid }) } },
    async (req) => withTenant(req, async (tx) => {
      const [g] = await orm(tx).select().from(remedialGroups).where(eq(remedialGroups.id, req.params.id));
      if (!g || !(await teachesSection(tx, authOf(req), g.sectionId, g.subject))) throw notFound('Support group');
      const gone = await orm(tx).delete(remedialMembers).where(and(eq(remedialMembers.groupId, g.id), eq(remedialMembers.studentId, req.params.studentId))).returning({ id: remedialMembers.studentId });
      if (!gone.length) throw notFound('Member');
      return { ok: true };
    }));

  // ── Class observations ──────────────────────────────────────────────────────
  const observe = requirePerm('observation.manage');
  const rating = z.number().int().min(1).max(4);

  app.post('/academic/observations', { preHandler: observe, schema: { tags, summary: 'Write up a class observation (draft until it is shared with the teacher)', body: z.object({
    teacherId: uuid, sectionId: uuid.optional(), subject: z.string().trim().max(60).default(''), observedOn: isoDate,
    ratings: z.object({ planning: rating, delivery: rating, engagement: rating, assessment: rating, management: rating }),
    strengths: z.string().trim().max(1000).default(''), nextSteps: z.string().trim().max(1000).default('') }) } },
  async (req, reply) => {
    const b = req.body;
    if (b.teacherId === authOf(req).userId) throw badRequest('You cannot write an observation about yourself.');
    const row = await withTenant(req, async (tx) => {
      const [t] = await orm(tx).select({ id: users.id }).from(users).where(and(eq(users.id, b.teacherId), eq(users.status, 'active')));
      if (!t) throw notFound('Teacher');
      const overall = Math.round((10 * AREAS.reduce((s, k) => s + b.ratings[k], 0)) / AREAS.length) / 10;
      const [o] = await orm(tx).insert(observations).values({ schoolId: schoolOf(req), teacherId: b.teacherId, observerId: authOf(req).userId, sectionId: b.sectionId ?? null,
        subject: b.subject, observedOn: b.observedOn, ratings: b.ratings, overall, strengths: b.strengths, nextSteps: b.nextSteps }).returning();
      return o!;
    });
    return reply.status(201).send(row);
  });

  app.get('/academic/observations', { preHandler: observe, schema: { tags, summary: 'All observations' } },
    async (req) => withTenant(req, (tx) => orm(tx).select({
      id: observations.id, teacherId: observations.teacherId, teacherName: users.name, subject: observations.subject, observedOn: observations.observedOn,
      overall: observations.overall, status: observations.status, ratings: observations.ratings,
    }).from(observations).innerJoin(users, eq(users.id, observations.teacherId)).orderBy(desc(observations.observedOn), asc(observations.id)).limit(200)));

  app.post('/academic/observations/:id/share', { preHandler: observe, schema: { tags, summary: 'Share the observation with the teacher', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [o] = await orm(tx).select().from(observations).where(eq(observations.id, req.params.id));
      if (!o) throw notFound('Observation');
      if (o.status === 'shared') throw conflict('This observation was already shared.');
      await orm(tx).update(observations).set({ status: 'shared', sharedAt: sql`now()` }).where(eq(observations.id, o.id));
      await enqueue(tx, schoolOf(req), 'notify', { userIds: [o.teacherId], kind: 'observation', title: 'A class observation was shared with you', body: 'Open it to see the feedback and next steps.', link: '/observations' });
      return { ok: true };
    }));

  app.get('/academic/observations/me', { schema: { tags, summary: 'Observations shared with me' } },
    async (req) => withTenant(req, (tx) => orm(tx).select({
      id: observations.id, subject: observations.subject, observedOn: observations.observedOn, overall: observations.overall, ratings: observations.ratings,
      strengths: observations.strengths, nextSteps: observations.nextSteps,
    }).from(observations).where(and(eq(observations.teacherId, authOf(req).userId), eq(observations.status, 'shared'))).orderBy(desc(observations.observedOn)).limit(50)));

  // ── Promotion review ────────────────────────────────────────────────────────
  const promo = requirePerm('exams.manage');
  app.get('/academic/promotion', { preHandler: promo, schema: { tags, summary: 'Each student of a section with attendance, failed subjects and a suggestion', querystring: z.object({ sectionId: uuid }) } },
    async (req) => withTenant(req, async (tx) => {
      const [yr] = await orm(tx).select().from(academicYears).where(eq(academicYears.isCurrent, true));
      if (!yr) throw badRequest('Set the current academic year first.');
      const [sec] = await orm(tx).select({ id: sections.id, classGrade: classes.grade }).from(sections)
        .innerJoin(classes, eq(classes.id, sections.classId)).where(eq(sections.id, req.query.sectionId));
      if (!sec) throw notFound('Section');
      // Each paper is judged by the pass mark its result was published with.
      const marks = await report<{ studentId: string; marks: string; maxMarks: number; grading: Grading | null }>(tx, sql`
        select m.student_id as "studentId", m.marks, p.max_marks as "maxMarks", e.grading from exam_marks m
          join exam_papers p on p.id = m.paper_id join exams e on e.id = p.exam_id join students st on st.id = m.student_id
        where st.section_id = ${req.query.sectionId} and e.status = 'published' and e.academic_year_id = ${yr.id} and not m.absent`);
      const now = await currentGrading(tx);
      const failedPapers = new Map<string, number>();
      for (const m of marks) {
        const result = gradeFor(rulesFor(m.grading ?? now, sec.classGrade), percentOf(Number(m.marks), m.maxMarks)!);
        if (!result.passed) failedPapers.set(m.studentId, (failedPapers.get(m.studentId) ?? 0) + 1);
      }
      const passPercent = rulesFor(now, sec.classGrade).passPercent;
      const rows = await report<{ id: string; firstName: string; lastName: string; rollNo: number | null; att: string | null; avg: string | null; decision: string | null; remark: string | null }>(tx, sql`
        select st.id, st.first_name, st.last_name, st.roll_no,
          (select round(100.0 * count(*) filter (where a.status in ('P','L','H')) / nullif(count(*), 0), 1) from attendance a where a.student_id = st.id and a.date between ${yr.startsOn}::date and ${yr.endsOn}::date) as att,
          (select round(avg(100.0 * m.marks / p.max_marks), 1) from exam_marks m join exam_papers p on p.id = m.paper_id join exams e on e.id = p.exam_id
             where m.student_id = st.id and e.status = 'published' and e.academic_year_id = ${yr.id} and not m.absent) as avg,
          d.decision, d.remark
        from students st left join promotion_decisions d on d.student_id = st.id and d.academic_year_id = ${yr.id}
        where st.section_id = ${req.query.sectionId} and st.status = 'active' order by st.roll_no nulls last, st.first_name, st.id`);
      const items = rows.map((r) => {
        const attendance = r.att === null ? null : Number(r.att);
        const failed = failedPapers.get(r.id) ?? 0;
        return {
          studentId: r.id, name: `${r.firstName} ${r.lastName}`.trim(), rollNo: r.rollNo, attendancePercent: attendance, failedPapers: failed,
          averagePercent: r.avg === null ? null : Number(r.avg), suggestion: promotionSuggestion(failed, attendance), decision: r.decision, remark: r.remark,
        };
      });
      return { year: yr.name, rules: { passPercent, minAttendance: MIN_ATTENDANCE, reviewAttendance: REVIEW_ATTENDANCE }, decided: items.filter((i) => i.decision).length, items };
    }));

  app.put('/academic/promotion/:id', { preHandler: promo, schema: { tags, summary: 'Record the decision for one student. A hold needs a reason; the parent is not told automatically', params: id, body: z.object({
    decision: z.enum(['promote', 'hold']), remark: z.string().trim().max(500).default('') }) } },
  async (req) => withTenant(req, async (tx) => {
    if (req.body.decision === 'hold' && req.body.remark.length < 5) throw badRequest('Say why the student is held back.');
    const [yr] = await orm(tx).select({ id: academicYears.id }).from(academicYears).where(eq(academicYears.isCurrent, true));
    const [st] = await orm(tx).select({ id: students.id }).from(students).where(eq(students.id, req.params.id));
    if (!yr) throw badRequest('Set the current academic year first.');
    if (!st) throw notFound('Student');
    const v = { decision: req.body.decision, remark: req.body.remark, decidedBy: authOf(req).userId, decidedAt: sql`now()` };
    await orm(tx).insert(promotionDecisions).values({ schoolId: schoolOf(req), studentId: st.id, academicYearId: yr.id, ...v })
      .onConflictDoUpdate({ target: [promotionDecisions.studentId, promotionDecisions.academicYearId], set: v });
    await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'promotion.decided', entity: 'student', entityId: st.id, meta: { decision: req.body.decision } });
    return { ok: true };
  }));

  // ── Doubts: the teacher's side ──────────────────────────────────────────────
  const mine = (a: Auth) => a.permissions.has('exams.manage') ? sql`true` : sql`(s.class_teacher_id = ${a.userId}
    or exists (select 1 from timetable_entries te where te.section_id = s.id and te.teacher_id = ${a.userId} and lower(te.subject) = lower(d.subject)))`;

  app.get('/academic/doubts', { preHandler: marks, schema: { tags, summary: 'Questions from my sections', querystring: z.object({ status: z.enum(['open', 'answered', 'all']).default('open') }) } },
    async (req) => withTenant(req, async (tx) => report(tx, sql`
      select d.id, d.subject, d.question, d.status, d.answer, d.created_at as "createdAt", st.first_name as "firstName", st.last_name as "lastName"
      from doubts d join students st on st.id = d.student_id join sections s on s.id = st.section_id
      where ${mine(authOf(req))} ${req.query.status === 'all' ? sql`` : sql`and d.status = ${req.query.status}`}
      order by d.created_at, d.id limit 100`)));

  app.post('/academic/doubts/:id/answer', { preHandler: marks, schema: { tags, summary: 'Answer a question; the parent is told', params: id, body: z.object({ answer: z.string().trim().min(2).max(2000) }) } },
    async (req) => withTenant(req, async (tx) => {
      const [d] = await report<{ id: string; studentId: string; subject: string; status: string }>(tx, sql`
        select d.id, d.student_id, d.subject, d.status from doubts d join students st on st.id = d.student_id join sections s on s.id = st.section_id
        where d.id = ${req.params.id} and ${mine(authOf(req))}`);
      if (!d) throw notFound('Question');
      if (d.status === 'answered') throw conflict('This question already has an answer.');
      await orm(tx).update(doubts).set({ status: 'answered', answer: req.body.answer, answeredBy: authOf(req).userId, answeredAt: sql`now()` }).where(eq(doubts.id, d.id));
      await tellGuardians(tx, schoolOf(req), d.studentId, 'doubt', `Your ${d.subject} question was answered`, req.body.answer.slice(0, 120));
      return { ok: true };
    }));
};

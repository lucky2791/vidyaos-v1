import { and, asc, count, desc, eq, exists, gt, inArray, or, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { orm, type Orm } from '../../core/orm.js';
import { audit, enqueue } from '../../core/util.js';
import { academicYears, classes, examMarks, examPapers, exams, gradingSchemes, guardians, sections, students, timetableEntries } from '../../db/schema.js';
import { CBSE_GRADING, bandProblem, gradeFor, groupProblem, percentOf, rulesFor, type Grading, type Group, type Rules } from './grading.domain.js';
import { loadReportCards, printReportCards } from './reportcard.js';

const id = z.object({ id: z.string().uuid() });

const band = z.object({ grade: z.string().trim().min(1).max(12), minPercent: z.number().int().min(0).max(100) });
const rulesBody = z.object({ mode: z.enum(['cbse', 'custom', 'marks']), passPercent: z.number().int().min(0).max(100), bands: z.array(band).max(20).default([]) });
const groupBody = rulesBody.extend({ name: z.string().trim().min(1).max(30), fromGrade: z.number().int().min(-5).max(12), toGrade: z.number().int().min(-5).max(12) });

interface Part { name: string; max: number }
const partList = z.array(z.object({ name: z.string().trim().min(1).max(20), max: z.number().int().min(1).max(1000) })).max(4);

/** A table is only stored for custom grades; CBSE's is always the one in the code. */
const resolved = <T extends Rules>(r: T): T => ({ ...r, bands: r.mode === 'cbse' ? CBSE_GRADING.bands : r.bands });
const stored = <T extends Rules>(r: T): T => ({ ...r, bands: r.mode === 'custom' ? r.bands : [] });

export async function currentGrading(tx: Tx): Promise<Grading> {
  const [row] = await orm(tx).select().from(gradingSchemes);
  if (!row) return CBSE_GRADING;
  return { ...resolved({ mode: row.mode as Grading['mode'], passPercent: row.passPercent, bands: row.bands }), groups: (row.groups as Group[]).map(resolved) };
}

/**
 * Condition over sections and exam_papers: may the caller enter these marks?
 * Exam managers: always. Teachers: their own class, or a subject they teach in that section.
 */
const mayEnter = (q: Orm, a: AuthContext) =>
  a.permissions.has('exams.manage')
    ? undefined
    : or(eq(sections.classTeacherId, a.userId), exists(q.select({ one: sql`1` }).from(timetableEntries).where(and(
        eq(timetableEntries.sectionId, sections.id),
        eq(timetableEntries.teacherId, a.userId),
        sql`lower(${timetableEntries.subject}) = lower(${examPapers.subject})`,
      ))));

async function examOf(tx: Tx, examId: string) {
  // Locked so publishing cannot happen while marks or subjects are being changed.
  const [e] = await orm(tx).select({ id: exams.id, name: exams.name, status: exams.status }).from(exams).where(eq(exams.id, examId)).for('update');
  if (!e) throw notFound('Exam');
  return e;
}

async function draftExam(tx: Tx, examId: string) {
  const e = await examOf(tx, examId);
  if (e.status !== 'draft') throw conflict('This exam is published. Unpublish it to make changes.');
  return e;
}

/** The paper and the section, if both exist, belong together and the caller may enter marks. */
async function paperAccess(tx: Tx, a: AuthContext, paperId: string, sectionId: string) {
  const q = orm(tx);
  const [row] = await q.select({
    examId: examPapers.examId, examName: exams.name, status: exams.status, subject: examPapers.subject, maxMarks: examPapers.maxMarks, parts: examPapers.parts,
    sectionLabel: sql<string>`${classes.name} || '-' || ${sections.name}`,
  }).from(examPapers)
    .innerJoin(exams, eq(exams.id, examPapers.examId))
    .innerJoin(classes, eq(classes.id, examPapers.classId))
    .innerJoin(sections, and(eq(sections.classId, examPapers.classId), eq(sections.id, sectionId)))
    .where(and(eq(examPapers.id, paperId), mayEnter(q, a)));
  if (!row) throw notFound('Subject for this class');
  return row;
}

/** Whether any marks are stored for the exam, or for one of its subjects. */
async function hasMarks(tx: Tx, where: { examId: string } | { paperId: string }) {
  const [found] = await orm(tx).select({ one: sql`1` }).from(examMarks)
    .innerJoin(examPapers, eq(examPapers.id, examMarks.paperId))
    .where('examId' in where ? eq(examPapers.examId, where.examId) : eq(examPapers.id, where.paperId))
    .limit(1);
  return !!found;
}

/** Published results of one student, newest exam first. The caller must already have checked the guardian link. */
export async function studentResults(tx: Tx, studentId: string) {
  const rows = await orm(tx).select({
    examId: exams.id, examName: exams.name, publishedAt: exams.publishedAt, grading: exams.grading,
    subject: examPapers.subject, maxMarks: examPapers.maxMarks, marks: examMarks.marks, absent: examMarks.absent,
    parts: examPapers.parts, partMarks: examMarks.parts, classGrade: classes.grade,
  }).from(examMarks)
    .innerJoin(examPapers, eq(examPapers.id, examMarks.paperId))
    .innerJoin(exams, eq(exams.id, examPapers.examId))
    .innerJoin(classes, eq(classes.id, examPapers.classId))
    .where(and(eq(examMarks.studentId, studentId), eq(exams.status, 'published')))
    .orderBy(desc(exams.publishedAt), asc(exams.id), asc(examPapers.subject));
  const byExam = new Map<string, typeof rows>();
  for (const r of rows) byExam.set(r.examId, [...(byExam.get(r.examId) ?? []), r]);
  return [...byExam.values()].map((list) => {
    const g = rulesFor(list[0].grading as Grading, list[0].classGrade);
    const subjects = list.map((r) => {
      const percent = percentOf(r.marks ?? 0, r.maxMarks)!;
      const result = gradeFor(g, percent);
      const parts = (r.parts as Part[] | null)?.map((p, i) => ({ ...p, marks: r.absent ? null : ((r.partMarks as number[] | null)?.[i] ?? null) })) ?? null;
      return { subject: r.subject, maxMarks: r.maxMarks, marks: r.marks, absent: r.absent, percent, grade: r.absent ? null : result.grade, passed: !r.absent && result.passed, parts };
    });
    const marks = subjects.reduce((s, x) => s + Number(x.marks ?? 0), 0);
    const maxMarks = subjects.reduce((s, x) => s + x.maxMarks, 0);
    const percent = percentOf(marks, maxMarks)!;
    return {
      examId: list[0].examId, examName: list[0].examName, publishedAt: list[0].publishedAt, subjects,
      /** The rules this class was graded by, for the scale on the report card. */
      grading: g,
      total: { marks, maxMarks, percent, grade: gradeFor(g, percent).grade, passed: subjects.every((x) => x.passed) },
    };
  });
}

export const examsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  // Parents use /parent/children/:id/results, which shows published exams only.
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Exams'];
  const enter = requirePerm('marks.enter', 'exams.manage');
  const manage = requirePerm('exams.manage');
  const log = (req: any, tx: Tx, action: string, entityId: string, meta?: Record<string, unknown>) =>
    audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action, entity: 'exam', entityId, meta });

  app.get('/grading', { preHandler: enter, schema: { tags, summary: 'Grading table of the school' } },
    async (req) => withTenant(req, async (tx) => currentGrading(tx)));

  app.put('/grading', {
    preHandler: manage,
    schema: {
      tags, summary: 'Choose CBSE grades, a custom table, or marks only; class groups may differ',
      // Groups left out are kept, so an older app that does not know them cannot wipe them.
      body: rulesBody.extend({ groups: z.array(groupBody).max(8).optional() }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const { groups, ...base } = req.body;
    const problem = (base.mode === 'custom' ? bandProblem(base.bands) : null) ?? (groups ? groupProblem(groups) : null);
    if (problem) throw badRequest(problem);
    return withTenant(req, async (tx) => {
      const values = { ...stored(base), ...(groups ? { groups: groups.map(stored) } : {}) };
      await orm(tx).insert(gradingSchemes).values({ schoolId, ...values })
        .onConflictDoUpdate({ target: gradingSchemes.schoolId, set: { ...values, updatedAt: sql`now()` } });
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'grading.updated', entity: 'grading', meta: { mode: base.mode, passPercent: base.passPercent, groups: groups?.length } });
      return currentGrading(tx);
    });
  });

  app.get('/exams', { preHandler: enter, schema: { tags, summary: 'Exams of the current academic year' } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      return q.select({
        id: exams.id, name: exams.name, status: exams.status, publishedAt: exams.publishedAt,
        papers: sql<number>`${q.select({ n: count() }).from(examPapers).where(eq(examPapers.examId, exams.id))}`.mapWith(Number),
      }).from(exams)
        .innerJoin(academicYears, and(eq(academicYears.id, exams.academicYearId), eq(academicYears.isCurrent, true)))
        .orderBy(desc(exams.createdAt), asc(exams.name));
    }));

  app.post('/exams', { preHandler: manage, schema: { tags, summary: 'Create an exam', body: z.object({ name: z.string().trim().min(2).max(60) }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        const q = orm(tx);
        const [year] = await q.select({ id: academicYears.id }).from(academicYears).where(eq(academicYears.isCurrent, true));
        if (!year) throw badRequest('Set a current academic year first.');
        const [row] = await q.insert(exams).values({ schoolId, academicYearId: year.id, name: req.body.name }).returning();
        const e = row!;
        await log(req, tx, 'exam.created', e.id, { name: req.body.name });
        return e;
      });
      return reply.status(201).send(row);
    });

  app.delete('/exams/:id', { preHandler: manage, schema: { tags, summary: 'Delete a draft exam with no marks', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const e = await draftExam(tx, req.params.id);
      if (await hasMarks(tx, { examId: e.id })) throw conflict('Marks have been entered for this exam, so it cannot be deleted.');
      await orm(tx).delete(exams).where(eq(exams.id, e.id));
      await log(req, tx, 'exam.deleted', e.id, { name: e.name });
      return { ok: true };
    }));

  app.get('/exams/:id', { preHandler: enter, schema: { tags, summary: 'Subjects of an exam, with marking progress per section', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const q = orm(tx);
      const [exam] = await q.select({ id: exams.id, name: exams.name, status: exams.status, publishedAt: exams.publishedAt }).from(exams).where(eq(exams.id, req.params.id));
      if (!exam) throw notFound('Exam');
      const inSection = and(eq(students.sectionId, sections.id), eq(students.status, 'active'));
      const total = q.select({ n: count() }).from(students).where(inSection);
      const entered = q.select({ n: count() }).from(examMarks)
        .innerJoin(students, eq(students.id, examMarks.studentId))
        .where(and(eq(examMarks.paperId, examPapers.id), inSection));
      const sheets = await q.select({
        paperId: examPapers.id, subject: examPapers.subject, maxMarks: examPapers.maxMarks, parts: examPapers.parts, classId: examPapers.classId, className: classes.name,
        sectionId: sections.id, sectionLabel: sql<string>`${classes.name} || '-' || ${sections.name}`,
        total: sql<number>`${total}`.mapWith(Number),
        entered: sql<number>`${entered}`.mapWith(Number),
      }).from(examPapers)
        .innerJoin(classes, eq(classes.id, examPapers.classId))
        .innerJoin(sections, eq(sections.classId, examPapers.classId))
        .where(and(eq(examPapers.examId, req.params.id), mayEnter(q, a)))
        .orderBy(asc(classes.grade), asc(classes.name), asc(sections.name), asc(examPapers.subject));
      return { ...exam, sheets };
    }));

  app.put('/exams/:id/papers', {
    preHandler: manage,
    schema: {
      tags, summary: 'Add subjects (or change max marks) for one or more classes', params: id,
      body: z.object({
        classIds: z.array(z.string().uuid()).min(1).max(30),
        // parts: left out keeps what is there, an empty list marks the subject as one number.
        subjects: z.array(z.object({ subject: z.string().trim().min(1).max(40), maxMarks: z.number().int().min(1).max(1000), parts: partList.optional() })).min(1).max(20),
      }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const { classIds, subjects } = req.body;
    return withTenant(req, async (tx) => {
      const exam = await draftExam(tx, req.params.id);
      // Foreign keys skip row-level security, so check the classes belong to this school.
      const q = orm(tx);
      const found = await q.select({ id: classes.id }).from(classes).where(inArray(classes.id, classIds));
      if (found.length !== new Set(classIds).size) throw notFound('Class');
      for (const classId of new Set(classIds)) {
        for (const s of subjects) {
          const [over] = await q.select({ one: sql`1` }).from(examMarks)
            .innerJoin(examPapers, eq(examPapers.id, examMarks.paperId))
            .where(and(eq(examPapers.examId, exam.id), eq(examPapers.classId, classId), eq(examPapers.subject, s.subject), gt(examMarks.marks, s.maxMarks)))
            .limit(1);
          if (over) throw conflict(`${s.subject}: some marks already entered are higher than ${s.maxMarks}.`);
          const [old] = await q.select({ id: examPapers.id, parts: examPapers.parts }).from(examPapers)
            .where(and(eq(examPapers.examId, exam.id), eq(examPapers.classId, classId), eq(examPapers.subject, s.subject)));
          const total = (list: Part[]) => list.reduce((n, p) => n + p.max, 0);
          const before = (old?.parts as Part[] | null) ?? null;
          const parts = s.parts === undefined ? (before && total(before) === s.maxMarks ? before : null) : s.parts.length ? s.parts : null;
          if (parts && (parts.length < 2 || total(parts) !== s.maxMarks)) throw badRequest(`${s.subject}: give at least two parts that add up to ${s.maxMarks}.`);
          // Marks already entered are tied to the parts they were entered in.
          const shape = (list: Part[] | null) => JSON.stringify(list?.map((p) => [p.name, p.max]) ?? null);
          if (old && shape(before) !== shape(parts) && await hasMarks(tx, { paperId: old.id })) {
            throw conflict(`${s.subject}: marks are already entered, so its parts cannot be changed.`);
          }
          await q.insert(examPapers).values({ schoolId, examId: exam.id, classId, subject: s.subject, maxMarks: s.maxMarks, parts })
            .onConflictDoUpdate({ target: [examPapers.examId, examPapers.classId, examPapers.subject], set: { maxMarks: s.maxMarks, parts } });
        }
      }
      await log(req, tx, 'exam.subjects_updated', exam.id, { classes: classIds.length, subjects: subjects.length });
      return { ok: true };
    });
  });

  app.delete('/exams/papers/:id', { preHandler: manage, schema: { tags, summary: 'Remove a subject that has no marks', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      const [p] = await q.select({ id: examPapers.id, examId: examPapers.examId }).from(examPapers).where(eq(examPapers.id, req.params.id));
      if (!p) throw notFound('Subject');
      await draftExam(tx, p.examId);
      if (await hasMarks(tx, { paperId: p.id })) throw conflict('Marks have been entered for this subject, so it cannot be removed.');
      await q.delete(examPapers).where(eq(examPapers.id, p.id));
      await log(req, tx, 'exam.subject_removed', p.examId);
      return { ok: true };
    }));

  app.get('/exams/papers/:id/marks', {
    preHandler: enter,
    schema: { tags, summary: 'Mark sheet of one subject for one section', params: id, querystring: z.object({ sectionId: z.string().uuid() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const paper = await paperAccess(tx, authOf(req), req.params.id, req.query.sectionId);
    const list = await orm(tx).select({
      id: students.id, firstName: students.firstName, lastName: students.lastName, rollNo: students.rollNo, admissionNo: students.admissionNo,
      marks: examMarks.marks, parts: examMarks.parts, absent: sql<boolean>`coalesce(${examMarks.absent}, false)`,
    }).from(students)
      .leftJoin(examMarks, and(eq(examMarks.studentId, students.id), eq(examMarks.paperId, req.params.id)))
      .where(and(eq(students.sectionId, req.query.sectionId), eq(students.status, 'active')))
      .orderBy(sql`${students.rollNo} nulls last`, asc(students.firstName));
    return { ...paper, students: list };
  }));

  app.put('/exams/papers/:id/marks', {
    preHandler: enter,
    schema: {
      tags, summary: 'Save marks. A blank entry (no marks, not absent) clears the student.', params: id,
      body: z.object({
        sectionId: z.string().uuid(),
        entries: z.array(z.object({
          studentId: z.string().uuid(), marks: z.number().min(0).max(1000).multipleOf(0.5).nullable(), absent: z.boolean().default(false),
          /** For a subject marked in parts; the total is worked out here. */
          parts: z.array(z.number().min(0).max(1000).multipleOf(0.5).nullable()).max(4).optional(),
        })).min(1).max(200),
      }),
    },
  }, async (req) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const { sectionId, entries } = req.body;
    return withTenant(req, async (tx) => {
      const paper = await paperAccess(tx, a, req.params.id, sectionId);
      await draftExam(tx, paper.examId);
      const q = orm(tx);
      const [fresh] = await q.select({ maxMarks: examPapers.maxMarks, parts: examPapers.parts }).from(examPapers).where(eq(examPapers.id, req.params.id));
      const split = fresh!.parts as Part[] | null;
      const rows = entries.map((e) => {
        if (!split || e.absent) return { ...e, parts: null };
        const given = e.parts ?? [];
        if (given.every((m) => m === null) && (e.parts !== undefined || e.marks === null)) return { ...e, marks: null, parts: null };
        if (given.length !== split.length || given.some((m) => m === null)) {
          throw badRequest(`Enter the marks of every part: ${split.map((p) => p.name).join(', ')}.${e.parts === undefined ? ' Update the app to enter them.' : ''}`);
        }
        const high = split.find((p, i) => given[i]! > p.max);
        if (high) throw badRequest(`${high.name} marks cannot be more than ${high.max}.`);
        return { ...e, marks: (given as number[]).reduce((n, m) => n + m, 0), parts: given as number[] };
      });
      if (rows.some((e) => !e.absent && e.marks !== null && e.marks > fresh!.maxMarks)) throw badRequest(`Marks cannot be more than ${fresh!.maxMarks}.`);
      const ids = entries.map((e) => e.studentId);
      const inSection = await q.select({ id: students.id }).from(students)
        .where(and(inArray(students.id, ids), eq(students.sectionId, sectionId), eq(students.status, 'active')));
      if (inSection.length !== new Set(ids).size) throw badRequest('Some students do not belong to this section.');
      for (const e of rows) {
        if (!e.absent && e.marks === null) {
          await q.delete(examMarks).where(and(eq(examMarks.paperId, req.params.id), eq(examMarks.studentId, e.studentId)));
          continue;
        }
        const entry = { marks: e.absent ? null : e.marks, parts: e.parts, absent: e.absent, enteredBy: a.userId };
        await q.insert(examMarks).values({ paperId: req.params.id, studentId: e.studentId, schoolId, ...entry })
          .onConflictDoUpdate({ target: [examMarks.paperId, examMarks.studentId], set: { ...entry, updatedAt: sql`now()` } });
      }
      await log(req, tx, 'exam.marks_saved', paper.examId, { subject: paper.subject, section: paper.sectionLabel, count: entries.length });
      return { saved: entries.length };
    });
  });

  app.get('/exams/:id/report-cards.pdf', {
    preHandler: enter,
    schema: { tags, summary: 'Report cards of one section (exam managers or the class teacher)', params: id, querystring: z.object({ sectionId: z.string().uuid() }) },
  }, async (req, reply) => {
    const a = authOf(req);
    const cards = await withTenant(req, async (tx) => {
      const q = orm(tx);
      const [section] = await q.select({ id: sections.id }).from(sections)
        .where(and(eq(sections.id, req.query.sectionId), a.permissions.has('exams.manage') ? undefined : eq(sections.classTeacherId, a.userId)));
      if (!section) throw notFound('Section');
      const list = await q.select({ id: students.id }).from(students)
        .where(and(eq(students.sectionId, req.query.sectionId), eq(students.status, 'active')))
        .orderBy(sql`${students.rollNo} nulls last`, asc(students.firstName));
      return loadReportCards(tx, req.params.id, list.map((s) => s.id));
    });
    const pdf = await printReportCards(app.deps.db, app.deps.config, cards);
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', 'inline; filename="report-cards.pdf"').send(pdf);
  });

  app.post('/exams/:id/publish', { preHandler: manage, schema: { tags, summary: 'Publish results to parents', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const exam = await draftExam(tx, req.params.id);
      const q = orm(tx);
      const parents = await q.selectDistinct({ id: guardians.userId }).from(examMarks)
        .innerJoin(examPapers, eq(examPapers.id, examMarks.paperId))
        .innerJoin(guardians, eq(guardians.studentId, examMarks.studentId))
        .where(eq(examPapers.examId, exam.id));
      if (!(await hasMarks(tx, { examId: exam.id }))) throw badRequest('Enter marks before publishing.');
      const grading = await currentGrading(tx);
      await q.update(exams).set({ status: 'published', publishedAt: sql`now()`, grading }).where(eq(exams.id, exam.id));
      if (parents.length) {
        await enqueue(tx, schoolId, 'notify', {
          userIds: parents.map((p) => p.id), kind: 'exam.published', title: `${exam.name} results are out`,
          body: 'Open the app to see the marks.', link: '/results',
        });
      }
      await log(req, tx, 'exam.published', exam.id, { name: exam.name });
      return { ok: true };
    }));

  app.post('/exams/:id/unpublish', { preHandler: manage, schema: { tags, summary: 'Hide results again to correct marks', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const exam = await examOf(tx, req.params.id);
      if (exam.status !== 'published') throw conflict('This exam is not published.');
      await orm(tx).update(exams).set({ status: 'draft', publishedAt: null, grading: null }).where(eq(exams.id, exam.id));
      await log(req, tx, 'exam.unpublished', exam.id, { name: exam.name });
      return { ok: true };
    }));
};

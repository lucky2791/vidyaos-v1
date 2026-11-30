import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, enqueue } from '../../core/util.js';
import { CBSE_GRADING, bandProblem, gradeFor, percentOf, type Grading } from './grading.domain.js';
import { loadReportCards, printReportCards } from './reportcard.js';

const id = z.object({ id: z.string().uuid() });

export async function currentGrading(tx: Tx): Promise<Grading> {
  const [row] = await tx<Grading[]>`select mode, bands, pass_percent from grading_schemes`;
  if (!row) return CBSE_GRADING;
  return { mode: row.mode, passPercent: row.passPercent, bands: row.mode === 'cbse' ? CBSE_GRADING.bands : row.bands };
}

/**
 * SQL condition (section alias se, paper alias p): may the caller enter these marks?
 * Exam managers: always. Teachers: their own class, or a subject they teach in that section.
 */
const mayEnter = (tx: Tx, a: AuthContext) =>
  a.permissions.has('exams.manage')
    ? tx`true`
    : tx`(se.class_teacher_id = ${a.userId} or exists (select 1 from timetable_entries t
        where t.section_id = se.id and t.teacher_id = ${a.userId} and lower(t.subject) = lower(p.subject)))`;

async function examOf(tx: Tx, examId: string) {
  // Locked so publishing cannot happen while marks or subjects are being changed.
  const [e] = await tx<{ id: string; name: string; status: 'draft' | 'published' }[]>`
    select id, name, status from exams where id = ${examId} for update`;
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
  const [row] = await tx<{ examId: string; examName: string; status: string; subject: string; maxMarks: number; sectionLabel: string }[]>`
    select p.exam_id, e.name as exam_name, e.status, p.subject, p.max_marks, c.name || '-' || se.name as section_label
    from exam_papers p join exams e on e.id = p.exam_id join classes c on c.id = p.class_id
    join sections se on se.class_id = p.class_id and se.id = ${sectionId}
    where p.id = ${paperId} and ${mayEnter(tx, a)}`;
  if (!row) throw notFound('Subject for this class');
  return row;
}

/** Published results of one student, newest exam first. The caller must already have checked the guardian link. */
export async function studentResults(tx: Tx, studentId: string) {
  const rows = await tx<{ examId: string; examName: string; publishedAt: string; grading: Grading; subject: string; maxMarks: number; marks: number | null; absent: boolean }[]>`
    select e.id as exam_id, e.name as exam_name, e.published_at, e.grading, p.subject, p.max_marks, m.marks, m.absent
    from exam_marks m join exam_papers p on p.id = m.paper_id join exams e on e.id = p.exam_id
    where m.student_id = ${studentId} and e.status = 'published'
    order by e.published_at desc, e.id, p.subject`;
  const exams = new Map<string, typeof rows>();
  for (const r of rows) exams.set(r.examId, [...(exams.get(r.examId) ?? []), r] as typeof rows);
  return [...exams.values()].map((list) => {
    const g = list[0].grading;
    const subjects = list.map((r) => {
      const percent = percentOf(r.marks ?? 0, r.maxMarks)!;
      const result = gradeFor(g, percent);
      return { subject: r.subject, maxMarks: r.maxMarks, marks: r.marks, absent: r.absent, percent, grade: r.absent ? null : result.grade, passed: !r.absent && result.passed };
    });
    const marks = subjects.reduce((s, x) => s + Number(x.marks ?? 0), 0);
    const maxMarks = subjects.reduce((s, x) => s + x.maxMarks, 0);
    const percent = percentOf(marks, maxMarks)!;
    return {
      examId: list[0].examId, examName: list[0].examName, publishedAt: list[0].publishedAt, subjects,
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
      tags, summary: 'Choose CBSE grades, a custom table, or marks only',
      body: z.object({
        mode: z.enum(['cbse', 'custom', 'marks']),
        passPercent: z.number().int().min(0).max(100),
        bands: z.array(z.object({ grade: z.string().trim().min(1).max(12), minPercent: z.number().int().min(0).max(100) })).max(20).default([]),
      }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const { mode, passPercent, bands } = req.body;
    if (mode === 'custom') {
      const problem = bandProblem(bands);
      if (problem) throw badRequest(problem);
    }
    return withTenant(req, async (tx) => {
      const stored = mode === 'custom' ? bands : [];
      await tx`insert into grading_schemes (school_id, mode, bands, pass_percent)
        values (${schoolId}, ${mode}, ${tx.json(stored as any)}, ${passPercent})
        on conflict (school_id) do update set mode = excluded.mode, bands = excluded.bands, pass_percent = excluded.pass_percent, updated_at = now()`;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'grading.updated', entity: 'grading', meta: { mode, passPercent } });
      return currentGrading(tx);
    });
  });

  app.get('/exams', { preHandler: enter, schema: { tags, summary: 'Exams of the current academic year' } },
    async (req) => withTenant(req, async (tx) => tx`
      select e.id, e.name, e.status, e.published_at,
        (select count(*)::int from exam_papers p where p.exam_id = e.id) as papers
      from exams e join academic_years y on y.id = e.academic_year_id and y.is_current
      order by e.created_at desc, e.name`));

  app.post('/exams', { preHandler: manage, schema: { tags, summary: 'Create an exam', body: z.object({ name: z.string().trim().min(2).max(60) }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        const [year] = await tx<{ id: string }[]>`select id from academic_years where is_current`;
        if (!year) throw badRequest('Set a current academic year first.');
        const [e] = await tx<{ id: string }[]>`insert into exams (school_id, academic_year_id, name)
          values (${schoolId}, ${year.id}, ${req.body.name}) returning *`;
        await log(req, tx, 'exam.created', e.id, { name: req.body.name });
        return e;
      });
      return reply.status(201).send(row);
    });

  app.delete('/exams/:id', { preHandler: manage, schema: { tags, summary: 'Delete a draft exam with no marks', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const e = await draftExam(tx, req.params.id);
      const [used] = await tx`select 1 from exam_marks m join exam_papers p on p.id = m.paper_id where p.exam_id = ${e.id} limit 1`;
      if (used) throw conflict('Marks have been entered for this exam, so it cannot be deleted.');
      await tx`delete from exams where id = ${e.id}`;
      await log(req, tx, 'exam.deleted', e.id, { name: e.name });
      return { ok: true };
    }));

  app.get('/exams/:id', { preHandler: enter, schema: { tags, summary: 'Subjects of an exam, with marking progress per section', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const [exam] = await tx`select id, name, status, published_at from exams where id = ${req.params.id}`;
      if (!exam) throw notFound('Exam');
      const sheets = await tx`
        select p.id as paper_id, p.subject, p.max_marks, p.class_id, c.name as class_name, se.id as section_id, c.name || '-' || se.name as section_label,
          (select count(*)::int from students st where st.section_id = se.id and st.status = 'active') as total,
          (select count(*)::int from exam_marks m join students st on st.id = m.student_id
             where m.paper_id = p.id and st.section_id = se.id and st.status = 'active') as entered
        from exam_papers p join classes c on c.id = p.class_id join sections se on se.class_id = p.class_id
        where p.exam_id = ${req.params.id} and ${mayEnter(tx, a)}
        order by c.grade, c.name, se.name, p.subject`;
      return { ...exam, sheets };
    }));

  app.put('/exams/:id/papers', {
    preHandler: manage,
    schema: {
      tags, summary: 'Add subjects (or change max marks) for one or more classes', params: id,
      body: z.object({
        classIds: z.array(z.string().uuid()).min(1).max(30),
        subjects: z.array(z.object({ subject: z.string().trim().min(1).max(40), maxMarks: z.number().int().min(1).max(1000) })).min(1).max(20),
      }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const { classIds, subjects } = req.body;
    return withTenant(req, async (tx) => {
      const exam = await draftExam(tx, req.params.id);
      // Foreign keys skip row-level security, so check the classes belong to this school.
      const found = await tx`select id from classes where id in ${tx(classIds)}`;
      if (found.length !== new Set(classIds).size) throw notFound('Class');
      for (const classId of new Set(classIds)) {
        for (const s of subjects) {
          const [over] = await tx`select 1 from exam_marks m join exam_papers p on p.id = m.paper_id
            where p.exam_id = ${exam.id} and p.class_id = ${classId} and p.subject = ${s.subject} and m.marks > ${s.maxMarks} limit 1`;
          if (over) throw conflict(`${s.subject}: some marks already entered are higher than ${s.maxMarks}.`);
          await tx`insert into exam_papers (school_id, exam_id, class_id, subject, max_marks)
            values (${schoolId}, ${exam.id}, ${classId}, ${s.subject}, ${s.maxMarks})
            on conflict (exam_id, class_id, subject) do update set max_marks = excluded.max_marks`;
        }
      }
      await log(req, tx, 'exam.subjects_updated', exam.id, { classes: classIds.length, subjects: subjects.length });
      return { ok: true };
    });
  });

  app.delete('/exams/papers/:id', { preHandler: manage, schema: { tags, summary: 'Remove a subject that has no marks', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [p] = await tx<{ id: string; examId: string }[]>`select id, exam_id from exam_papers where id = ${req.params.id}`;
      if (!p) throw notFound('Subject');
      await draftExam(tx, p.examId);
      const [used] = await tx`select 1 from exam_marks where paper_id = ${p.id} limit 1`;
      if (used) throw conflict('Marks have been entered for this subject, so it cannot be removed.');
      await tx`delete from exam_papers where id = ${p.id}`;
      await log(req, tx, 'exam.subject_removed', p.examId);
      return { ok: true };
    }));

  app.get('/exams/papers/:id/marks', {
    preHandler: enter,
    schema: { tags, summary: 'Mark sheet of one subject for one section', params: id, querystring: z.object({ sectionId: z.string().uuid() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const paper = await paperAccess(tx, authOf(req), req.params.id, req.query.sectionId);
    const students = await tx`
      select st.id, st.first_name, st.last_name, st.roll_no, st.admission_no, m.marks, coalesce(m.absent, false) as absent
      from students st left join exam_marks m on m.student_id = st.id and m.paper_id = ${req.params.id}
      where st.section_id = ${req.query.sectionId} and st.status = 'active'
      order by st.roll_no nulls last, st.first_name`;
    return { ...paper, students };
  }));

  app.put('/exams/papers/:id/marks', {
    preHandler: enter,
    schema: {
      tags, summary: 'Save marks. A blank entry (no marks, not absent) clears the student.', params: id,
      body: z.object({
        sectionId: z.string().uuid(),
        entries: z.array(z.object({ studentId: z.string().uuid(), marks: z.number().min(0).max(1000).multipleOf(0.5).nullable(), absent: z.boolean().default(false) })).min(1).max(200),
      }),
    },
  }, async (req) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const { sectionId, entries } = req.body;
    return withTenant(req, async (tx) => {
      const paper = await paperAccess(tx, a, req.params.id, sectionId);
      await draftExam(tx, paper.examId);
      const [fresh] = await tx<{ maxMarks: number }[]>`select max_marks from exam_papers where id = ${req.params.id}`;
      if (entries.some((e) => !e.absent && e.marks !== null && e.marks > fresh.maxMarks)) throw badRequest(`Marks cannot be more than ${fresh.maxMarks}.`);
      const ids = entries.map((e) => e.studentId);
      const inSection = await tx`select id from students where id in ${tx(ids)} and section_id = ${sectionId} and status = 'active'`;
      if (inSection.length !== new Set(ids).size) throw badRequest('Some students do not belong to this section.');
      for (const e of entries) {
        if (!e.absent && e.marks === null) {
          await tx`delete from exam_marks where paper_id = ${req.params.id} and student_id = ${e.studentId}`;
          continue;
        }
        await tx`insert into exam_marks (paper_id, student_id, school_id, marks, absent, entered_by)
          values (${req.params.id}, ${e.studentId}, ${schoolId}, ${e.absent ? null : e.marks}, ${e.absent}, ${a.userId})
          on conflict (paper_id, student_id) do update set marks = excluded.marks, absent = excluded.absent, entered_by = excluded.entered_by, updated_at = now()`;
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
      const [section] = await tx`select id from sections where id = ${req.query.sectionId}
        and ${a.permissions.has('exams.manage') ? tx`true` : tx`class_teacher_id = ${a.userId}`}`;
      if (!section) throw notFound('Section');
      const students = await tx<{ id: string }[]>`select id from students where section_id = ${req.query.sectionId} and status = 'active' order by roll_no nulls last, first_name`;
      return loadReportCards(tx, req.params.id, students.map((s) => s.id));
    });
    const pdf = await printReportCards(app.deps.db, app.deps.config, cards);
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', 'inline; filename="report-cards.pdf"').send(pdf);
  });

  app.post('/exams/:id/publish', { preHandler: manage, schema: { tags, summary: 'Publish results to parents', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const exam = await draftExam(tx, req.params.id);
      const parents = await tx<{ id: string }[]>`
        select distinct g.user_id as id from exam_marks m join exam_papers p on p.id = m.paper_id
        join guardians g on g.student_id = m.student_id where p.exam_id = ${exam.id}`;
      const [any] = await tx`select 1 from exam_marks m join exam_papers p on p.id = m.paper_id where p.exam_id = ${exam.id} limit 1`;
      if (!any) throw badRequest('Enter marks before publishing.');
      const grading = await currentGrading(tx);
      await tx`update exams set status = 'published', published_at = now(), grading = ${tx.json(grading as any)} where id = ${exam.id}`;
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
      await tx`update exams set status = 'draft', published_at = null, grading = null where id = ${exam.id}`;
      await log(req, tx, 'exam.unpublished', exam.id, { name: exam.name });
      return { ok: true };
    }));
};

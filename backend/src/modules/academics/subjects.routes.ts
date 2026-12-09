import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { and, asc, count, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, notFound } from '../../core/errors.js';
import { orm, report } from '../../core/orm.js';
import { audit } from '../../core/util.js';
import {
  academicYears, classes, classSubjects, examPapers, feeHeads, feeStructures, holidays, homework, roles, schoolLogos, sections, students, subjects,
  timetableEntries, timetablePeriods, users,
} from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
const name = z.string().trim().min(1).max(40);
const classIds = z.array(z.string().uuid()).max(60);

/** Foreign keys skip row-level security, so classes named by the caller are checked to be this school's. */
async function mustBeClasses(tx: Tx, ids: string[]) {
  if (!ids.length) return;
  const found = await orm(tx).select({ id: classes.id }).from(classes).where(inArray(classes.id, ids));
  if (found.length !== new Set(ids).size) throw notFound('Class');
}

/** Adds a subject unless it is already there (whatever the capitals), and returns its id. */
async function subjectId(tx: Tx, schoolId: string, value: string) {
  const q = orm(tx);
  await q.insert(subjects).values({ schoolId, name: value }).onConflictDoNothing();
  const [row] = await q.select({ id: subjects.id }).from(subjects).where(sql`lower(${subjects.name}) = lower(${value})`);
  return row!.id;
}

export const subjectRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Master entry'];
  const write = requirePerm('academics.write');
  const log = (tx: Tx, req: Parameters<typeof audit>[1], action: string, meta: Record<string, unknown>) =>
    audit(tx, req, { schoolId: schoolOf(req!), userId: authOf(req!).userId, action, entity: 'subject', meta });

  app.get('/subjects', { preHandler: requirePerm('academics.read'), schema: { tags, summary: 'Subjects of the school, with the classes that study each' } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      const list = await q.select({ id: subjects.id, name: subjects.name }).from(subjects).orderBy(asc(subjects.name));
      const links = await q.select({ subjectId: classSubjects.subjectId, classId: classSubjects.classId }).from(classSubjects);
      return list.map((s) => ({ ...s, classIds: links.filter((l) => l.subjectId === s.id).map((l) => l.classId) }));
    }));

  app.post('/subjects', { preHandler: write, schema: { tags, summary: 'Add subjects, optionally to some classes', body: z.object({ names: z.array(name).min(1).max(40), classIds: classIds.default([]) }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      await withTenant(req, async (tx) => {
        await mustBeClasses(tx, req.body.classIds);
        for (const value of req.body.names) {
          const subject = await subjectId(tx, schoolId, value);
          if (req.body.classIds.length) await orm(tx).insert(classSubjects).values(req.body.classIds.map((classId) => ({ schoolId, classId, subjectId: subject }))).onConflictDoNothing();
        }
        await log(tx, req, 'subjects.added', { count: req.body.names.length });
      });
      return reply.status(201).send({ ok: true });
    });

  app.put('/subjects/:id', { preHandler: write, schema: { tags, summary: 'Choose which classes study a subject', params: id, body: z.object({ classIds }) } },
    async (req) => withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const q = orm(tx);
      const [found] = await q.select({ id: subjects.id }).from(subjects).where(eq(subjects.id, req.params.id));
      if (!found) throw notFound('Subject');
      await mustBeClasses(tx, req.body.classIds);
      await q.delete(classSubjects).where(eq(classSubjects.subjectId, found.id));
      if (req.body.classIds.length) await q.insert(classSubjects).values([...new Set(req.body.classIds)].map((classId) => ({ schoolId, classId, subjectId: found.id })));
      await log(tx, req, 'subjects.classes_changed', { classes: req.body.classIds.length });
      return { ok: true };
    }));

  app.delete('/subjects/:id', { preHandler: write, schema: { tags, summary: 'Remove a subject from the master (past records keep it)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [gone] = await orm(tx).delete(subjects).where(eq(subjects.id, req.params.id)).returning({ name: subjects.name });
      if (!gone) throw notFound('Subject');
      await log(tx, req, 'subjects.removed', { name: gone.name });
      return { ok: true };
    }));

  app.post('/subjects/collect', { preHandler: write, schema: { tags, summary: 'Fill the master from the timetable, homework and exams already entered' } },
    async (req) => withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const q = orm(tx);
      const used = await q.select({ name: examPapers.subject, classId: examPapers.classId }).from(examPapers)
        .union(q.select({ name: timetableEntries.subject, classId: sections.classId }).from(timetableEntries).innerJoin(sections, eq(sections.id, timetableEntries.sectionId)))
        .union(q.select({ name: homework.subject, classId: sections.classId }).from(homework).innerJoin(sections, eq(sections.id, homework.sectionId)));
      if (!used.length) throw badRequest('No subject has been entered anywhere yet.');
      const before = await q.$count(subjects);
      const ids = new Map<string, string>();
      for (const row of used) {
        const value = row.name.trim().slice(0, 40);
        if (!value) continue;
        const key = value.toLowerCase();
        if (!ids.has(key)) ids.set(key, await subjectId(tx, schoolId, value));
        await q.insert(classSubjects).values({ schoolId, classId: row.classId, subjectId: ids.get(key)! }).onConflictDoNothing();
      }
      const added = (await q.$count(subjects)) - before;
      await log(tx, req, 'subjects.collected', { added });
      return { added };
    }));

  // ── What a school still has to enter ────────────────────────────────────
  app.get('/setup/checklist', { preHandler: write, schema: { tags, summary: 'How much of each master entry is filled' } },
    async (req) => withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const q = orm(tx);
      const [{ staff } = { staff: 0 }] = await q.select({ staff: count() }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
        .where(and(eq(users.schoolId, schoolId), eq(users.status, 'active'), sql`${roles.key} <> 'parent'`));
      const [year] = await q.select({ name: academicYears.name }).from(academicYears).where(eq(academicYears.isCurrent, true));
      const [yearId] = await report<{ id: string }>(tx, sql`select id from academic_years where is_current limit 1`);
      return {
        year: year?.name ?? null,
        classes: await q.$count(classes),
        sections: await q.$count(sections),
        sectionsWithoutTeacher: await q.$count(sections, isNull(sections.classTeacherId)),
        subjects: await q.$count(subjects),
        staff,
        students: await q.$count(students, eq(students.status, 'active')),
        periods: await q.$count(timetablePeriods, eq(timetablePeriods.isBreak, false)),
        timetable: await q.$count(timetableEntries, isNotNull(timetableEntries.subject)),
        feeHeads: await q.$count(feeHeads, eq(feeHeads.isActive, true)),
        feeAmounts: yearId ? await q.$count(feeStructures, eq(feeStructures.academicYearId, yearId.id)) : 0,
        holidays: await q.$count(holidays),
        logo: (await q.$count(schoolLogos)) > 0,
      };
    }));
};

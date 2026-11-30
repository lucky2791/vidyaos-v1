import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { conflict, notFound } from '../../core/errors.js';
import { assertOwned, assertStaff } from '../../core/ownership.js';
import { academicYears, classes, holidays, sections, students, users } from '../../db/schema.js';
import { audit, isoDate } from '../../core/util.js';
import { and, asc, desc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';

const id = z.object({ id: z.string().uuid() });
const sectionBody = z.object({
  name: z.string().trim().min(1).max(10),
  room: z.string().max(20).optional(),
  capacity: z.number().int().min(1).max(200).default(40),
  classTeacherId: z.string().uuid().nullable().optional(),
});

export const academicsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Academics'];
  const write = requirePerm('academics.write');
  const log = (req: any, tx: any, action: string, entity: string, entityId: string, meta?: Record<string, unknown>) =>
    audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action, entity, entityId, meta });

  // ── Academic years ─────────────────────────────────────────────────────
  app.get('/academic-years', { preHandler: requirePerm('academics.read'), schema: { tags, summary: 'Academic years' } },
    async (req) => withTenant(req, (tx) => orm(tx).select().from(academicYears).orderBy(desc(academicYears.startsOn))));

  app.post('/academic-years', {
    preHandler: write,
    schema: { tags, summary: 'Add an academic year', body: z.object({ name: z.string().min(4).max(20), startsOn: isoDate, endsOn: isoDate, isCurrent: z.boolean().default(false) }) },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const q = orm(tx);
      if (req.body.isCurrent) await q.update(academicYears).set({ isCurrent: false }).where(eq(academicYears.isCurrent, true));
      const [created] = await q.insert(academicYears)
        .values({ schoolId, name: req.body.name, startsOn: req.body.startsOn, endsOn: req.body.endsOn, isCurrent: req.body.isCurrent }).returning();
      const y = created!;
      await log(req, tx, 'academic_year.created', 'academic_year', y.id);
      return y;
    });
    return reply.status(201).send(row);
  });

  app.post('/academic-years/:id/make-current', { preHandler: write, schema: { tags, summary: 'Make this the current year', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      await q.update(academicYears).set({ isCurrent: false }).where(and(eq(academicYears.isCurrent, true), ne(academicYears.id, req.params.id)));
      const [y] = await q.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, req.params.id)).returning();
      if (!y) throw notFound('Academic year');
      await log(req, tx, 'academic_year.made_current', 'academic_year', y.id);
      return y;
    }));

  // ── Classes with sections ──────────────────────────────────────────────
  app.get('/classes', {
    preHandler: requirePerm('academics.read', 'students.read', 'attendance.read', 'fees.read'),
    schema: { tags, summary: 'Classes with their sections, class teacher and student counts' },
  }, async (req) => withTenant(req, (tx) => {
    const q = orm(tx);
    const enrolled = q.select({ n: sql`count(*)::int` }).from(students).where(and(eq(students.sectionId, sections.id), eq(students.status, 'active')));
    return q.select({
      id: classes.id, name: classes.name, grade: classes.grade,
      sections: sql<unknown[]>`coalesce(json_agg(json_build_object(
        'id', ${sections.id}, 'name', ${sections.name}, 'room', ${sections.room}, 'capacity', ${sections.capacity},
        'classTeacherId', ${sections.classTeacherId}, 'classTeacherName', ${users.name}, 'students', ${enrolled}
      ) order by ${sections.name}) filter (where ${sections.id} is not null), '[]')`,
    }).from(classes)
      .leftJoin(sections, eq(sections.classId, classes.id))
      .leftJoin(users, eq(users.id, sections.classTeacherId))
      .groupBy(classes.id).orderBy(asc(classes.grade), asc(classes.name));
  }));

  app.post('/classes', {
    preHandler: write,
    schema: { tags, summary: 'Add a class, optionally with sections', body: z.object({ name: z.string().trim().min(1).max(30), grade: z.number().int().min(-2).max(12), sections: z.array(z.string().trim().min(1).max(10)).default(['A']) }) },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const q = orm(tx);
      const [created] = await q.insert(classes).values({ schoolId, name: req.body.name, grade: req.body.grade }).returning();
      const c = created!;
      for (const s of [...new Set(req.body.sections)]) {
        await q.insert(sections).values({ schoolId, classId: c.id, name: s.toUpperCase() });
      }
      await log(req, tx, 'class.created', 'class', c.id, { name: c.name });
      return c;
    });
    return reply.status(201).send(row);
  });

  app.put('/classes/:id', {
    preHandler: write,
    schema: { tags, summary: 'Rename a class', params: id, body: z.object({ name: z.string().trim().min(1).max(30), grade: z.number().int().min(-2).max(12) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const [c] = await orm(tx).update(classes).set({ name: req.body.name, grade: req.body.grade }).where(eq(classes.id, req.params.id)).returning();
    if (!c) throw notFound('Class');
    await log(req, tx, 'class.updated', 'class', c.id);
    return c;
  }));

  app.delete('/classes/:id', { preHandler: write, schema: { tags, summary: 'Delete an empty class', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      const n = await q.$count(students, eq(students.classId, req.params.id));
      if (n > 0) throw conflict('This class still has students. Move them first.');
      const [c] = await q.delete(classes).where(eq(classes.id, req.params.id)).returning({ id: classes.id });
      if (!c) throw notFound('Class');
      await log(req, tx, 'class.deleted', 'class', req.params.id);
      return { ok: true };
    }));

  app.post('/classes/:id/sections', { preHandler: write, schema: { tags, summary: 'Add a section', params: id, body: sectionBody } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        await assertOwned(tx, classes, [req.params.id], 'Class');
        await assertStaff(tx, req.body.classTeacherId, 'Teacher');
        const [created] = await orm(tx).insert(sections).values({
          schoolId, classId: req.params.id, name: req.body.name.toUpperCase(), room: req.body.room ?? null, capacity: req.body.capacity, classTeacherId: req.body.classTeacherId ?? null,
        }).returning();
        const s = created!;
        await log(req, tx, 'section.created', 'section', s.id);
        return s;
      });
      return reply.status(201).send(row);
    });

  app.put('/sections/:id', { preHandler: write, schema: { tags, summary: 'Edit a section / assign class teacher', params: id, body: sectionBody } },
    async (req) => withTenant(req, async (tx) => {
      await assertStaff(tx, req.body.classTeacherId, 'Teacher');
      const [s] = await orm(tx).update(sections)
        .set({ name: req.body.name.toUpperCase(), room: req.body.room ?? null, capacity: req.body.capacity, classTeacherId: req.body.classTeacherId ?? null })
        .where(eq(sections.id, req.params.id)).returning();
      if (!s) throw notFound('Section');
      await log(req, tx, 'section.updated', 'section', s.id, { classTeacherId: s.classTeacherId });
      return s;
    }));

  app.delete('/sections/:id', { preHandler: write, schema: { tags, summary: 'Delete an empty section', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      const n = await q.$count(students, eq(students.sectionId, req.params.id));
      if (n > 0) throw conflict('This section still has students. Move them first.');
      const [gone] = await q.delete(sections).where(eq(sections.id, req.params.id)).returning({ id: sections.id });
      if (!gone) throw notFound('Section');
      await log(req, tx, 'section.deleted', 'section', req.params.id);
      return { ok: true };
    }));

  // ── Holidays ──────────────────────────────────────────────────────────
  app.get('/holidays', { schema: { tags, summary: 'Holidays (optionally in a date range)', querystring: z.object({ from: isoDate.optional(), to: isoDate.optional() }) } },
    async (req) => withTenant(req, (tx) => orm(tx).select().from(holidays)
      .where(and(req.query.from ? gte(holidays.date, req.query.from) : undefined, req.query.to ? lte(holidays.date, req.query.to) : undefined))
      .orderBy(asc(holidays.date))));

  app.post('/holidays', { preHandler: write, schema: { tags, summary: 'Add a holiday', body: z.object({ date: isoDate, name: z.string().trim().min(2).max(80) }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        const [created] = await orm(tx).insert(holidays).values({ schoolId, date: req.body.date, name: req.body.name }).returning();
        const h = created!;
        await log(req, tx, 'holiday.created', 'holiday', h.id);
        return h;
      });
      return reply.status(201).send(row);
    });

  app.delete('/holidays/:id', { preHandler: write, schema: { tags, summary: 'Remove a holiday', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [gone] = await orm(tx).delete(holidays).where(eq(holidays.id, req.params.id)).returning({ id: holidays.id });
      if (!gone) throw notFound('Holiday');
      await log(req, tx, 'holiday.deleted', 'holiday', req.params.id);
      return { ok: true };
    }));
};

import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { conflict, notFound } from '../../core/errors.js';
import { assertOwned, assertStaff } from '../../core/ownership.js';
import { classes as classesTable } from '../../db/schema.js';
import { audit, isoDate } from '../../core/util.js';

const id = z.object({ id: z.string().uuid() });
const sectionBody = z.object({
  name: z.string().min(1).max(10),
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
    async (req) => withTenant(req, (tx) => tx`select * from academic_years order by starts_on desc`));

  app.post('/academic-years', {
    preHandler: write,
    schema: { tags, summary: 'Add an academic year', body: z.object({ name: z.string().min(4).max(20), startsOn: isoDate, endsOn: isoDate, isCurrent: z.boolean().default(false) }) },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      if (req.body.isCurrent) await tx`update academic_years set is_current = false where is_current`;
      const [y] = await tx`insert into academic_years (school_id, name, starts_on, ends_on, is_current)
        values (${schoolId}, ${req.body.name}, ${req.body.startsOn}, ${req.body.endsOn}, ${req.body.isCurrent}) returning *`;
      await log(req, tx, 'academic_year.created', 'academic_year', y.id);
      return y;
    });
    return reply.status(201).send(row);
  });

  app.post('/academic-years/:id/make-current', { preHandler: write, schema: { tags, summary: 'Make this the current year', params: id } },
    async (req) => withTenant(req, async (tx) => {
      await tx`update academic_years set is_current = false where is_current and id <> ${req.params.id}`;
      const [y] = await tx`update academic_years set is_current = true where id = ${req.params.id} returning *`;
      if (!y) throw notFound('Academic year');
      await log(req, tx, 'academic_year.made_current', 'academic_year', y.id);
      return y;
    }));

  // ── Classes with sections ──────────────────────────────────────────────
  app.get('/classes', {
    preHandler: requirePerm('academics.read', 'students.read', 'attendance.read', 'fees.read'),
    schema: { tags, summary: 'Classes with their sections, class teacher and student counts' },
  }, async (req) => withTenant(req, (tx) => tx`
    select c.id, c.name, c.grade,
      coalesce(json_agg(json_build_object(
        'id', se.id, 'name', se.name, 'room', se.room, 'capacity', se.capacity,
        'classTeacherId', se.class_teacher_id, 'classTeacherName', u.name,
        'students', (select count(*)::int from students st where st.section_id = se.id and st.status = 'active')
      ) order by se.name) filter (where se.id is not null), '[]') as sections
    from classes c
    left join sections se on se.class_id = c.id
    left join users u on u.id = se.class_teacher_id
    group by c.id order by c.grade, c.name`));

  app.post('/classes', {
    preHandler: write,
    schema: { tags, summary: 'Add a class, optionally with sections', body: z.object({ name: z.string().min(1).max(30), grade: z.number().int().min(-2).max(12), sections: z.array(z.string().min(1).max(10)).default(['A']) }) },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const [c] = await tx`insert into classes (school_id, name, grade) values (${schoolId}, ${req.body.name}, ${req.body.grade}) returning *`;
      for (const s of [...new Set(req.body.sections)]) {
        await tx`insert into sections (school_id, class_id, name) values (${schoolId}, ${c.id}, ${s.toUpperCase()})`;
      }
      await log(req, tx, 'class.created', 'class', c.id, { name: c.name });
      return c;
    });
    return reply.status(201).send(row);
  });

  app.put('/classes/:id', {
    preHandler: write,
    schema: { tags, summary: 'Rename a class', params: id, body: z.object({ name: z.string().min(1).max(30), grade: z.number().int().min(-2).max(12) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const [c] = await tx`update classes set name = ${req.body.name}, grade = ${req.body.grade} where id = ${req.params.id} returning *`;
    if (!c) throw notFound('Class');
    await log(req, tx, 'class.updated', 'class', c.id);
    return c;
  }));

  app.delete('/classes/:id', { preHandler: write, schema: { tags, summary: 'Delete an empty class', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [{ n }] = await tx`select count(*)::int as n from students where class_id = ${req.params.id}`;
      if (n > 0) throw conflict('This class still has students. Move them first.');
      const [c] = await tx`delete from classes where id = ${req.params.id} returning id`;
      if (!c) throw notFound('Class');
      await log(req, tx, 'class.deleted', 'class', req.params.id);
      return { ok: true };
    }));

  app.post('/classes/:id/sections', { preHandler: write, schema: { tags, summary: 'Add a section', params: id, body: sectionBody } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        await assertOwned(tx, classesTable, [req.params.id], 'Class');
        await assertStaff(tx, req.body.classTeacherId, 'Teacher');
        const [s] = await tx`insert into sections (school_id, class_id, name, room, capacity, class_teacher_id)
          values (${schoolId}, ${req.params.id}, ${req.body.name.toUpperCase()}, ${req.body.room ?? null}, ${req.body.capacity}, ${req.body.classTeacherId ?? null})
          returning *`;
        await log(req, tx, 'section.created', 'section', s.id);
        return s;
      });
      return reply.status(201).send(row);
    });

  app.put('/sections/:id', { preHandler: write, schema: { tags, summary: 'Edit a section / assign class teacher', params: id, body: sectionBody } },
    async (req) => withTenant(req, async (tx) => {
      await assertStaff(tx, req.body.classTeacherId, 'Teacher');
      const [s] = await tx`update sections set name = ${req.body.name.toUpperCase()}, room = ${req.body.room ?? null},
          capacity = ${req.body.capacity}, class_teacher_id = ${req.body.classTeacherId ?? null}
        where id = ${req.params.id} returning *`;
      if (!s) throw notFound('Section');
      await log(req, tx, 'section.updated', 'section', s.id, { classTeacherId: s.classTeacherId });
      return s;
    }));

  app.delete('/sections/:id', { preHandler: write, schema: { tags, summary: 'Delete an empty section', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [{ n }] = await tx`select count(*)::int as n from students where section_id = ${req.params.id}`;
      if (n > 0) throw conflict('This section still has students. Move them first.');
      await tx`delete from sections where id = ${req.params.id}`;
      await log(req, tx, 'section.deleted', 'section', req.params.id);
      return { ok: true };
    }));

  // ── Holidays ──────────────────────────────────────────────────────────
  app.get('/holidays', { schema: { tags, summary: 'Holidays (optionally in a date range)', querystring: z.object({ from: isoDate.optional(), to: isoDate.optional() }) } },
    async (req) => withTenant(req, (tx) => tx`
      select * from holidays where ${req.query.from ? tx`date >= ${req.query.from}` : tx`true`}
        and ${req.query.to ? tx`date <= ${req.query.to}` : tx`true`} order by date`));

  app.post('/holidays', { preHandler: write, schema: { tags, summary: 'Add a holiday', body: z.object({ date: isoDate, name: z.string().min(2).max(80) }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        const [h] = await tx`insert into holidays (school_id, date, name) values (${schoolId}, ${req.body.date}, ${req.body.name}) returning *`;
        await log(req, tx, 'holiday.created', 'holiday', h.id);
        return h;
      });
      return reply.status(201).send(row);
    });

  app.delete('/holidays/:id', { preHandler: write, schema: { tags, summary: 'Remove a holiday', params: id } },
    async (req) => withTenant(req, async (tx) => {
      await tx`delete from holidays where id = ${req.params.id}`;
      await log(req, tx, 'holiday.deleted', 'holiday', req.params.id);
      return { ok: true };
    }));
};

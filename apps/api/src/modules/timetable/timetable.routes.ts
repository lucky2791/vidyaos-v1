import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, forbidden, notFound } from '../../core/errors.js';
import { audit } from '../../core/util.js';

const id = z.object({ id: z.string().uuid() });
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

const periodsOf = (tx: Tx) => tx`
  select id, number, label, to_char(starts_at, 'HH24:MI') as starts_at, to_char(ends_at, 'HH24:MI') as ends_at, is_break
  from timetable_periods order by number`;

/** Periods plus the weekly slots of one section. Also used by the parent app. */
export async function sectionTimetable(tx: Tx, sectionId: string) {
  const periods = await periodsOf(tx);
  const entries = await tx`
    select e.id, e.day, e.period_id, e.subject, e.teacher_id, u.name as teacher_name
    from timetable_entries e left join users u on u.id = e.teacher_id
    where e.section_id = ${sectionId}`;
  return { periods, entries };
}

export const timetableRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  // Parents use /parent/children/:id/timetable, which checks the guardian link.
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Timetable'];
  const read = requirePerm('academics.read');
  const manage = requirePerm('timetable.manage');

  app.get('/timetable/periods', { preHandler: read, schema: { tags, summary: 'School periods (bell timings)' } },
    async (req) => withTenant(req, async (tx) => periodsOf(tx)));

  app.put('/timetable/periods', {
    preHandler: manage,
    schema: {
      tags, summary: 'Replace the period list. Removing a period also removes its classes.',
      body: z.object({
        periods: z.array(z.object({ label: z.string().trim().min(1).max(30), startsAt: hhmm, endsAt: hhmm, isBreak: z.boolean().default(false) })).max(20),
      }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const list = req.body.periods;
    list.forEach((p, i) => {
      if (p.endsAt <= p.startsAt) throw badRequest(`${p.label}: end time must be after start time.`);
      if (i > 0 && p.startsAt < list[i - 1].endsAt) throw badRequest(`${p.label} starts before the previous period ends.`);
    });
    return withTenant(req, async (tx) => {
      for (const [i, p] of list.entries()) {
        await tx`insert into timetable_periods (school_id, number, label, starts_at, ends_at, is_break)
          values (${schoolId}, ${i + 1}, ${p.label}, ${p.startsAt}, ${p.endsAt}, ${p.isBreak})
          on conflict (school_id, number) do update set label = excluded.label, starts_at = excluded.starts_at,
            ends_at = excluded.ends_at, is_break = excluded.is_break`;
      }
      await tx`delete from timetable_periods where number > ${list.length}`;
      // A period turned into a break cannot keep classes.
      await tx`delete from timetable_entries e using timetable_periods p where p.id = e.period_id and p.is_break`;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'timetable.periods_updated', entity: 'timetable', meta: { count: list.length } });
      return periodsOf(tx);
    });
  });

  app.get('/timetable/sections/:id', { preHandler: read, schema: { tags, summary: 'Weekly timetable of a section', params: id } },
    async (req) => withTenant(req, (tx) => sectionTimetable(tx, req.params.id)));

  app.get('/timetable/mine', { preHandler: read, schema: { tags, summary: 'My own teaching week' } },
    async (req) => withTenant(req, async (tx) => ({
      periods: await periodsOf(tx),
      entries: await tx`
        select e.id, e.day, e.period_id, e.subject, e.section_id, c.name || '-' || se.name as section_label, se.room
        from timetable_entries e join sections se on se.id = e.section_id join classes c on c.id = se.class_id
        where e.teacher_id = ${authOf(req).userId}`,
    })));

  app.get('/timetable/teachers', { preHandler: manage, schema: { tags, summary: 'Staff who can be given a period' } },
    async (req) => withTenant(req, async (tx) => tx`
      select u.id, u.name from users u join roles r on r.id = u.role_id
      where r.key <> 'parent' and u.status = 'active' order by u.name`));

  app.put('/timetable/sections/:id/slots', {
    preHandler: manage,
    schema: {
      tags, summary: 'Set or clear one slot (empty subject clears it)', params: id,
      body: z.object({
        day: z.number().int().min(1).max(6),
        periodId: z.string().uuid(),
        subject: z.string().trim().max(40),
        teacherId: z.string().uuid().nullable().default(null),
      }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    return withTenant(req, async (tx) => {
      // Foreign keys are not subject to row-level security, so check each id belongs to this school.
      const [section] = await tx<{ id: string }[]>`select id from sections where id = ${req.params.id}`;
      if (!section) throw notFound('Section');
      const [period] = await tx<{ isBreak: boolean }[]>`select is_break from timetable_periods where id = ${b.periodId}`;
      if (!period) throw notFound('Period');
      if (period.isBreak) throw badRequest('A break cannot have a class.');
      if (b.teacherId) {
        const [t] = await tx`select 1 from users u join roles r on r.id = u.role_id where u.id = ${b.teacherId} and r.key <> 'parent'`;
        if (!t) throw notFound('Teacher');
      }
      if (!b.subject) {
        await tx`delete from timetable_entries where section_id = ${section.id} and day = ${b.day} and period_id = ${b.periodId}`;
      } else {
        await tx`insert into timetable_entries (school_id, section_id, period_id, day, subject, teacher_id)
          values (${schoolId}, ${section.id}, ${b.periodId}, ${b.day}, ${b.subject}, ${b.teacherId})
          on conflict (section_id, day, period_id) do update set subject = excluded.subject, teacher_id = excluded.teacher_id`;
      }
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'timetable.slot_updated', entity: 'section', entityId: section.id, meta: { day: b.day, subject: b.subject } });
      return { ok: true };
    });
  });
};

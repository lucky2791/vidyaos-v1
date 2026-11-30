import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, forbidden, notFound } from '../../core/errors.js';
import { audit } from '../../core/util.js';
import { and, asc, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { classes, roles, sections, timetableEntries, timetablePeriods, users } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

const periodsOf = (tx: Tx) => orm(tx).select({
  id: timetablePeriods.id, number: timetablePeriods.number, label: timetablePeriods.label,
  startsAt: sql<string>`to_char(${timetablePeriods.startsAt}, 'HH24:MI')`, endsAt: sql<string>`to_char(${timetablePeriods.endsAt}, 'HH24:MI')`,
  isBreak: timetablePeriods.isBreak,
}).from(timetablePeriods).orderBy(asc(timetablePeriods.number));

/** Periods plus the weekly slots of one section. Also used by the parent app. */
export async function sectionTimetable(tx: Tx, sectionId: string) {
  const periods = await periodsOf(tx);
  const entries = await orm(tx).select({
    id: timetableEntries.id, day: timetableEntries.day, periodId: timetableEntries.periodId, subject: timetableEntries.subject,
    teacherId: timetableEntries.teacherId, teacherName: users.name,
  }).from(timetableEntries).leftJoin(users, eq(users.id, timetableEntries.teacherId)).where(eq(timetableEntries.sectionId, sectionId));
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
      const q = orm(tx);
      for (const [i, p] of list.entries()) {
        const period = { label: p.label, startsAt: p.startsAt, endsAt: p.endsAt, isBreak: p.isBreak };
        await q.insert(timetablePeriods).values({ schoolId, number: i + 1, ...period })
          .onConflictDoUpdate({ target: [timetablePeriods.schoolId, timetablePeriods.number], set: period });
      }
      await q.delete(timetablePeriods).where(gt(timetablePeriods.number, list.length));
      // A period turned into a break cannot keep classes.
      await q.delete(timetableEntries).where(inArray(timetableEntries.periodId,
        q.select({ id: timetablePeriods.id }).from(timetablePeriods).where(eq(timetablePeriods.isBreak, true))));
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'timetable.periods_updated', entity: 'timetable', meta: { count: list.length } });
      return periodsOf(tx);
    });
  });

  app.get('/timetable/sections/:id', { preHandler: read, schema: { tags, summary: 'Weekly timetable of a section', params: id } },
    async (req) => withTenant(req, (tx) => sectionTimetable(tx, req.params.id)));

  app.get('/timetable/mine', { preHandler: read, schema: { tags, summary: 'My own teaching week' } },
    async (req) => withTenant(req, async (tx) => ({
      periods: await periodsOf(tx),
      entries: await orm(tx).select({
        id: timetableEntries.id, day: timetableEntries.day, periodId: timetableEntries.periodId, subject: timetableEntries.subject,
        sectionId: timetableEntries.sectionId, sectionLabel: sql<string>`${classes.name} || '-' || ${sections.name}`, room: sections.room,
      }).from(timetableEntries)
        .innerJoin(sections, eq(sections.id, timetableEntries.sectionId))
        .innerJoin(classes, eq(classes.id, sections.classId))
        .where(eq(timetableEntries.teacherId, authOf(req).userId)),
    })));

  app.get('/timetable/teachers', { preHandler: manage, schema: { tags, summary: 'Staff who can be given a period' } },
    async (req) => withTenant(req, async (tx) => orm(tx).select({ id: users.id, name: users.name }).from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(and(ne(roles.key, 'parent'), eq(users.status, 'active'))).orderBy(asc(users.name))));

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
      const q = orm(tx);
      const [section] = await q.select({ id: sections.id }).from(sections).where(eq(sections.id, req.params.id));
      if (!section) throw notFound('Section');
      const [period] = await q.select({ isBreak: timetablePeriods.isBreak }).from(timetablePeriods).where(eq(timetablePeriods.id, b.periodId));
      if (!period) throw notFound('Period');
      if (period.isBreak) throw badRequest('A break cannot have a class.');
      if (b.teacherId) {
        const [t] = await q.select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
          .where(and(eq(users.id, b.teacherId), ne(roles.key, 'parent')));
        if (!t) throw notFound('Teacher');
      }
      if (!b.subject) {
        await q.delete(timetableEntries).where(and(eq(timetableEntries.sectionId, section.id), eq(timetableEntries.day, b.day), eq(timetableEntries.periodId, b.periodId)));
      } else {
        const slot = { subject: b.subject, teacherId: b.teacherId };
        await q.insert(timetableEntries).values({ schoolId, sectionId: section.id, periodId: b.periodId, day: b.day, ...slot })
          .onConflictDoUpdate({ target: [timetableEntries.sectionId, timetableEntries.day, timetableEntries.periodId], set: slot });
      }
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'timetable.slot_updated', entity: 'section', entityId: section.id, meta: { day: b.day, subject: b.subject } });
      return { ok: true };
    });
  });
};

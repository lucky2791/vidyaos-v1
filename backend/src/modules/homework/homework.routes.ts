import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, forbidden, notFound } from '../../core/errors.js';
import { audit, enqueue, isoDate, offsetOf, pageQuery, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, asc, desc, eq, exists, inArray, or, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { classes, homework, sections, timetableEntries, users } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });

/** Condition over homework. `null` means every section. */
const inSections = (ids: string[] | null) => (ids === null ? undefined : inArray(homework.sectionId, ids));

/** Homework rows, newest first. Also used by the parent app. */
export function listHomework(tx: Tx, o: { sectionIds: string[] | null; limit: number; offset: number }) {
  return orm(tx).select({
    id: homework.id, sectionId: homework.sectionId, subject: homework.subject, title: homework.title, details: homework.details,
    dueDate: homework.dueDate, createdAt: homework.createdAt, createdBy: homework.createdBy,
    author: users.name, sectionLabel: sql<string>`${classes.name} || '-' || ${sections.name}`,
  }).from(homework)
    .innerJoin(sections, eq(sections.id, homework.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .leftJoin(users, eq(users.id, homework.createdBy))
    .where(inSections(o.sectionIds))
    .orderBy(desc(homework.createdAt), asc(homework.id)).limit(o.limit).offset(o.offset);
}

/**
 * Sections the caller may give homework to. Timetable managers: all. Teachers:
 * sections where they are class teacher or have a period.
 */
function writableSections(tx: Tx, a: AuthContext) {
  const q = orm(tx);
  const mine = a.permissions.has('timetable.manage')
    ? undefined
    : or(eq(sections.classTeacherId, a.userId), exists(q.select({ one: sql`1` }).from(timetableEntries)
        .where(and(eq(timetableEntries.sectionId, sections.id), eq(timetableEntries.teacherId, a.userId)))));
  return q.select({ id: sections.id, label: sql<string>`${classes.name} || '-' || ${sections.name}` })
    .from(sections).innerJoin(classes, eq(classes.id, sections.classId))
    .where(mine).orderBy(asc(classes.grade), asc(classes.name), asc(sections.name));
}

export const homeworkRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  // Parents use /parent/children/:id/homework, which checks the guardian link.
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Homework'];
  const write = requirePerm('homework.write');

  app.get('/homework/sections', { preHandler: write, schema: { tags, summary: 'Sections I can give homework to' } },
    async (req) => withTenant(req, async (tx) => writableSections(tx, authOf(req))));

  app.get('/homework', {
    preHandler: requirePerm('academics.read'),
    schema: { tags, summary: 'Homework, newest first', querystring: pageQuery.extend({ sectionId: z.string().uuid().optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const q = req.query;
    // Without a section filter, a teacher sees their own sections; managers and office staff see all.
    const own = a.permissions.has('homework.write') && !a.permissions.has('timetable.manage');
    const sectionIds = q.sectionId ? [q.sectionId] : own ? (await writableSections(tx, a)).map((s) => s.id) : null;
    const total = await orm(tx).$count(homework, inSections(sectionIds));
    const items = await listHomework(tx, { sectionIds, limit: q.pageSize, offset: offsetOf(q) });
    return { items, total, page: q.page, pageSize: q.pageSize };
  }));

  app.post('/homework', {
    preHandler: write,
    schema: {
      tags, summary: 'Give homework (notifies parents of the section)',
      body: z.object({
        sectionId: z.string().uuid(),
        subject: z.string().trim().min(1).max(40),
        title: z.string().trim().min(3).max(140),
        details: z.string().max(4000).default(''),
        dueDate: isoDate,
      }),
    },
  }, async (req, reply) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      if (!(await writableSections(tx, a)).some((s) => s.id === b.sectionId)) throw forbidden('You can give homework only to your own sections.');
      const s = await getSettings(tx, schoolId, ['school.timezone']);
      if (b.dueDate < todayIn(s['school.timezone'])) throw badRequest('The due date cannot be in the past.');
      const [created] = await orm(tx).insert(homework)
        .values({ schoolId, sectionId: b.sectionId, subject: b.subject, title: b.title, details: b.details, dueDate: b.dueDate, createdBy: a.userId })
        .returning();
      const h = created!;
      await enqueue(tx, schoolId, 'homework.published', { homeworkId: h.id });
      await audit(tx, req, { schoolId, userId: a.userId, action: 'homework.published', entity: 'homework', entityId: h.id, meta: { subject: b.subject } });
      return h;
    });
    return reply.status(201).send(row);
  });

  app.delete('/homework/:id', { preHandler: write, schema: { tags, summary: 'Remove homework (author or timetable manager)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const q = orm(tx);
      const [h] = await q.select({ id: homework.id, createdBy: homework.createdBy, title: homework.title }).from(homework).where(eq(homework.id, req.params.id));
      if (!h) throw notFound('Homework');
      if (h.createdBy !== a.userId && !a.permissions.has('timetable.manage')) throw forbidden('Only the teacher who gave this homework can remove it.');
      await q.delete(homework).where(eq(homework.id, h.id));
      await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: 'homework.removed', entity: 'homework', entityId: h.id, meta: { title: h.title } });
      return { ok: true };
    }));
};

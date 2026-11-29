import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, forbidden, notFound } from '../../core/errors.js';
import { audit, enqueue, isoDate, offsetOf, pageQuery, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';

const id = z.object({ id: z.string().uuid() });

/** SQL condition on homework (alias h). `null` means every section. */
const inSections = (tx: Tx, ids: string[] | null) =>
  ids === null ? tx`true` : ids.length ? tx`h.section_id in ${tx(ids)}` : tx`false`;

/** Homework rows, newest first. Also used by the parent app. */
export function listHomework(tx: Tx, o: { sectionIds: string[] | null; limit: number; offset: number }) {
  return tx`
    select h.id, h.section_id, h.subject, h.title, h.details, h.due_date, h.created_at, h.created_by,
      u.name as author, c.name || '-' || se.name as section_label
    from homework h join sections se on se.id = h.section_id join classes c on c.id = se.class_id
    left join users u on u.id = h.created_by
    where ${inSections(tx, o.sectionIds)}
    order by h.created_at desc, h.id limit ${o.limit} offset ${o.offset}`;
}

/**
 * Sections the caller may give homework to. Timetable managers: all. Teachers:
 * sections where they are class teacher or have a period.
 */
function writableSections(tx: Tx, a: AuthContext) {
  const mine = a.permissions.has('timetable.manage')
    ? tx`true`
    : tx`(se.class_teacher_id = ${a.userId} or exists (select 1 from timetable_entries e where e.section_id = se.id and e.teacher_id = ${a.userId}))`;
  return tx<{ id: string; label: string }[]>`
    select se.id, c.name || '-' || se.name as label from sections se join classes c on c.id = se.class_id
    where ${mine} order by c.grade, c.name, se.name`;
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
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from homework h where ${inSections(tx, sectionIds)}`;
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
      const [h] = await tx`
        insert into homework (school_id, section_id, subject, title, details, due_date, created_by)
        values (${schoolId}, ${b.sectionId}, ${b.subject}, ${b.title}, ${b.details}, ${b.dueDate}, ${a.userId})
        returning *`;
      await enqueue(tx, schoolId, 'homework.published', { homeworkId: h.id });
      await audit(tx, req, { schoolId, userId: a.userId, action: 'homework.published', entity: 'homework', entityId: h.id, meta: { subject: b.subject } });
      return h;
    });
    return reply.status(201).send(row);
  });

  app.delete('/homework/:id', { preHandler: write, schema: { tags, summary: 'Remove homework (author or timetable manager)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const [h] = await tx<{ id: string; createdBy: string | null; title: string }[]>`select id, created_by, title from homework where id = ${req.params.id}`;
      if (!h) throw notFound('Homework');
      if (h.createdBy !== a.userId && !a.permissions.has('timetable.manage')) throw forbidden('Only the teacher who gave this homework can remove it.');
      await tx`delete from homework where id = ${h.id}`;
      await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: 'homework.removed', entity: 'homework', entityId: h.id, meta: { title: h.title } });
      return { ok: true };
    }));
};

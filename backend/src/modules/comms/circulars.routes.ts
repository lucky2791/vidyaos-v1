import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { notFound } from '../../core/errors.js';
import { assertOwned } from '../../core/ownership.js';
import { classes as classesTable } from '../../db/schema.js';
import { audit, boolQuery, enqueue, offsetOf, pageQuery } from '../../core/util.js';
import { audienceUserIds, visibleTo } from './audience.js';

const id = z.object({ id: z.string().uuid() });

export const circularsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Circulars'];

  app.get('/circulars', {
    preHandler: requirePerm('circulars.read'),
    schema: { tags, summary: 'Circulars visible to me, newest first', querystring: pageQuery.extend({ q: z.string().max(80).optional(), unread: boolQuery.optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const q = req.query;
    const where = tx`${visibleTo(tx, a)}
      ${q.q ? tx`and (c.title ilike ${'%' + q.q + '%'} or c.body ilike ${'%' + q.q + '%'})` : tx``}
      ${q.unread ? tx`and r.read_at is null` : tx``}`;
    const from = tx`circulars c left join circular_reads r on r.circular_id = c.id and r.user_id = ${a.userId} left join users u on u.id = c.created_by`;
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from ${from} where ${where}`;
    const [{ unread }] = await tx<{ unread: number }[]>`select count(*)::int as unread from circulars c left join circular_reads r on r.circular_id = c.id and r.user_id = ${a.userId} where ${visibleTo(tx, a)} and r.read_at is null`;
    const items = await tx`
      select c.id, c.title, left(c.body, 220) as preview, c.audience, c.class_ids, c.priority, c.published_at, u.name as author, r.read_at,
        ${a.permissions.has('circulars.write') ? tx`(select count(*)::int from circular_reads cr where cr.circular_id = c.id)` : tx`null::int`} as read_count,
        (select coalesce(array_agg(cl.name order by cl.grade), '{}') from classes cl where cl.id = any(c.class_ids))
          || (select coalesce(array_agg(cl.name || '-' || se.name order by cl.grade, se.name), '{}') from sections se join classes cl on cl.id = se.class_id where se.id = any(c.section_ids)) as class_names
      from ${from} where ${where} order by c.published_at desc limit ${q.pageSize} offset ${offsetOf(q)}`;
    return { items, total, unread, page: q.page, pageSize: q.pageSize };
  }));

  app.get('/circulars/:id', { preHandler: requirePerm('circulars.read'), schema: { tags, summary: 'Open a circular (marks it read)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const [c] = await tx<any[]>`
        select c.*, u.name as author, (select coalesce(array_agg(cl.name order by cl.grade), '{}') from classes cl where cl.id = any(c.class_ids))
          || (select coalesce(array_agg(cl.name || '-' || se.name order by cl.grade, se.name), '{}') from sections se join classes cl on cl.id = se.class_id where se.id = any(c.section_ids)) as class_names
        from circulars c left join users u on u.id = c.created_by where c.id = ${req.params.id} and ${visibleTo(tx, a)}`;
      if (!c) throw notFound('Circular');
      await tx`insert into circular_reads (circular_id, user_id, school_id) values (${c.id}, ${a.userId}, ${c.schoolId}) on conflict do nothing`;
      let stats = null;
      if (a.permissions.has('circulars.write')) {
        const audience = await audienceUserIds(tx, c);
        const [{ reads }] = await tx<{ reads: number }[]>`select count(*)::int as reads from circular_reads where circular_id = ${c.id}`;
        stats = { audience: audience.length, reads };
      }
      return { ...c, stats };
    }));

  app.post('/circulars/:id/read', { preHandler: requirePerm('circulars.read'), schema: { tags, summary: 'Mark read (used by offline sync)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      await tx`insert into circular_reads (circular_id, user_id, school_id) select id, ${authOf(req).userId}, school_id from circulars where id = ${req.params.id} on conflict do nothing`;
      return { ok: true };
    }));

  app.post('/circulars', {
    preHandler: requirePerm('circulars.write'),
    schema: {
      tags, summary: 'Publish a circular (notifies the audience by push and in-app)',
      body: z.object({
        title: z.string().min(3).max(140),
        body: z.string().min(3).max(10_000),
        audience: z.enum(['all', 'parents', 'staff', 'classes']),
        classIds: z.array(z.string().uuid()).default([]),
        priority: z.enum(['normal', 'important', 'urgent']).default('normal'),
      }).refine((b) => b.audience !== 'classes' || b.classIds.length > 0, { message: 'Pick at least one class', path: ['classIds'] }),
    },
  }, async (req, reply) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      if (b.audience === 'classes') await assertOwned(tx, classesTable, b.classIds, 'Class');
      const [c] = await tx`
        insert into circulars (school_id, title, body, audience, class_ids, priority, created_by)
        values (${schoolId}, ${b.title}, ${b.body}, ${b.audience}, ${b.audience === 'classes' ? b.classIds : []}, ${b.priority}, ${a.userId})
        returning *`;
      await tx`insert into circular_reads (circular_id, user_id, school_id) values (${c.id}, ${a.userId}, ${schoolId})`;
      await enqueue(tx, schoolId, 'circular.published', { circularId: c.id });
      await audit(tx, req, { schoolId, userId: a.userId, action: 'circular.published', entity: 'circular', entityId: c.id, meta: { audience: b.audience } });
      return c;
    });
    return reply.status(201).send(row);
  });

  app.delete('/circulars/:id', { preHandler: requirePerm('circulars.write'), schema: { tags, summary: 'Withdraw a circular', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [c] = await tx`delete from circulars where id = ${req.params.id} returning id, title`;
      if (!c) throw notFound('Circular');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'circular.withdrawn', entity: 'circular', entityId: c.id, meta: { title: c.title } });
      return { ok: true };
    }));
};

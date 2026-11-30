import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { notFound } from '../../core/errors.js';
import { assertOwned } from '../../core/ownership.js';
import { circularReads, circulars, classes, sections, users } from '../../db/schema.js';
import { audit, boolQuery, enqueue, offsetOf, pageQuery } from '../../core/util.js';
import { audienceUserIds, visibleTo } from './audience.js';
import { and, count, desc, eq, getTableColumns, ilike, isNull, or, sql } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';

const id = z.object({ id: z.string().uuid() });

/** The names of the classes and sections a circular is addressed to. */
function classNames(tx: Tx) {
  const q = orm(tx);
  const ofClasses = q.select({ names: sql`coalesce(array_agg(${classes.name} order by ${classes.grade}), '{}')` })
    .from(classes).where(sql`${classes.id} = any(${circulars.classIds})`);
  const ofSections = q.select({ names: sql`coalesce(array_agg(${classes.name} || '-' || ${sections.name} order by ${classes.grade}, ${sections.name}), '{}')` })
    .from(sections).innerJoin(classes, eq(classes.id, sections.classId)).where(sql`${sections.id} = any(${circulars.sectionIds})`);
  return sql<string[]>`${ofClasses} || ${ofSections}`;
}

export const circularsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Circulars'];

  app.get('/circulars', {
    preHandler: requirePerm('circulars.read'),
    schema: { tags, summary: 'Circulars visible to me, newest first', querystring: pageQuery.extend({ q: z.string().max(80).optional(), unread: boolQuery.optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const { page, pageSize, q: search, unread: onlyUnread } = req.query;
    const q = orm(tx);
    const myRead = and(eq(circularReads.circularId, circulars.id), eq(circularReads.userId, a.userId));
    const where = and(
      visibleTo(tx, a),
      search ? or(ilike(circulars.title, `%${search}%`), ilike(circulars.body, `%${search}%`)) : undefined,
      onlyUnread ? isNull(circularReads.readAt) : undefined,
    );
    const [found] = await q.select({ total: count() }).from(circulars).leftJoin(circularReads, myRead).where(where);
    const [waiting] = await q.select({ unread: count() }).from(circulars).leftJoin(circularReads, myRead).where(and(visibleTo(tx, a), isNull(circularReads.readAt)));
    const reads = q.select({ n: count() }).from(circularReads).where(eq(circularReads.circularId, circulars.id));
    const items = await q.select({
      id: circulars.id, title: circulars.title, preview: sql<string>`left(${circulars.body}, 220)`, audience: circulars.audience,
      classIds: circulars.classIds, priority: circulars.priority, publishedAt: circulars.publishedAt, author: users.name, readAt: circularReads.readAt,
      readCount: a.permissions.has('circulars.write') ? sql<number | null>`${reads}`.mapWith(Number) : sql<number | null>`null::int`,
      classNames: classNames(tx),
    }).from(circulars).leftJoin(circularReads, myRead).leftJoin(users, eq(users.id, circulars.createdBy))
      .where(where).orderBy(desc(circulars.publishedAt)).limit(pageSize).offset(offsetOf(req.query));
    return { items, total: found!.total, unread: waiting!.unread, page, pageSize };
  }));

  app.get('/circulars/:id', { preHandler: requirePerm('circulars.read'), schema: { tags, summary: 'Open a circular (marks it read)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const q = orm(tx);
      const [c] = await q.select({ ...getTableColumns(circulars), author: users.name, classNames: classNames(tx) })
        .from(circulars).leftJoin(users, eq(users.id, circulars.createdBy)).where(and(eq(circulars.id, req.params.id), visibleTo(tx, a)));
      if (!c) throw notFound('Circular');
      await q.insert(circularReads).values({ circularId: c.id, userId: a.userId, schoolId: c.schoolId }).onConflictDoNothing();
      let stats = null;
      if (a.permissions.has('circulars.write')) {
        const audience = await audienceUserIds(tx, c);
        stats = { audience: audience.length, reads: await q.$count(circularReads, eq(circularReads.circularId, c.id)) };
      }
      return { ...c, stats };
    }));

  app.post('/circulars/:id/read', { preHandler: requirePerm('circulars.read'), schema: { tags, summary: 'Mark read (used by offline sync)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      const [c] = await q.select({ id: circulars.id, schoolId: circulars.schoolId }).from(circulars).where(eq(circulars.id, req.params.id));
      if (c) await q.insert(circularReads).values({ circularId: c.id, userId: authOf(req).userId, schoolId: c.schoolId }).onConflictDoNothing();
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
      if (b.audience === 'classes') await assertOwned(tx, classes, b.classIds, 'Class');
      const q = orm(tx);
      const [created] = await q.insert(circulars)
        .values({ schoolId, title: b.title, body: b.body, audience: b.audience, classIds: b.audience === 'classes' ? b.classIds : [], priority: b.priority, createdBy: a.userId })
        .returning();
      const c = created!;
      await q.insert(circularReads).values({ circularId: c.id, userId: a.userId, schoolId });
      await enqueue(tx, schoolId, 'circular.published', { circularId: c.id });
      await audit(tx, req, { schoolId, userId: a.userId, action: 'circular.published', entity: 'circular', entityId: c.id, meta: { audience: b.audience } });
      return c;
    });
    return reply.status(201).send(row);
  });

  app.delete('/circulars/:id', { preHandler: requirePerm('circulars.write'), schema: { tags, summary: 'Withdraw a circular', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [c] = await orm(tx).delete(circulars).where(eq(circulars.id, req.params.id)).returning({ id: circulars.id, title: circulars.title });
      if (!c) throw notFound('Circular');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'circular.withdrawn', entity: 'circular', entityId: c.id, meta: { title: c.title } });
      return { ok: true };
    }));
};

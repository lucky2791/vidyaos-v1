import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, enqueue, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { canteenItems, canteenPreorders, canteenSales, classes, guardians, sections, students } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
/** An item with this many or fewer left goes on the re-order list. */
const REORDER_AT = 10;

const todayOf = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);

export const canteenRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Canteen'];
  const manage = requirePerm('canteen.manage');

  app.get('/canteen/items', { preHandler: manage, schema: { tags, summary: 'Menu with stock, and the re-order list' } },
    async (req) => withTenant(req, async (tx) => {
      const items = await orm(tx).select().from(canteenItems).orderBy(asc(canteenItems.category), asc(canteenItems.name));
      return { items, reorder: items.filter((i) => i.stock <= REORDER_AT).map((i) => ({ id: i.id, name: i.name, stock: i.stock })) };
    }));

  app.post('/canteen/items', { preHandler: manage, schema: { tags, summary: 'Add a menu item', body: z.object({
    name: z.string().trim().min(2).max(60), category: z.string().trim().min(2).max(30).default('Snacks'), pricePaise: z.number().int().min(0).max(1_000_000),
    allergen: z.string().trim().max(60).default(''), stock: z.number().int().min(0).max(100_000).default(0), healthy: z.boolean().default(false) }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const [dup] = await orm(tx).select({ id: canteenItems.id }).from(canteenItems).where(sql`lower(${canteenItems.name}) = lower(${req.body.name})`);
      if (dup) throw conflict('There is already an item with this name.');
      const [i] = await orm(tx).insert(canteenItems).values({ schoolId, ...req.body }).returning();
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'canteen.item_added', entity: 'canteen_item', entityId: i!.id });
      return i!;
    });
    return reply.status(201).send(row);
  });

  app.patch('/canteen/items/:id', { preHandler: manage, schema: { tags, summary: 'Switch an item on or off, or change its price or stock', params: id, body: z.object({
    available: z.boolean().optional(), pricePaise: z.number().int().min(0).max(1_000_000).optional(), stock: z.number().int().min(0).max(100_000).optional() }).refine((b) => Object.keys(b).length > 0, 'Nothing to change') } },
  async (req) => withTenant(req, async (tx) => {
    const [row] = await orm(tx).update(canteenItems).set(req.body).where(eq(canteenItems.id, req.params.id)).returning();
    if (!row) throw notFound('Item');
    await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'canteen.item_changed', entity: 'canteen_item', entityId: row.id, meta: req.body });
    return row;
  }));

  app.post('/canteen/sales', { preHandler: manage, schema: { tags, summary: 'Sell an item at the counter', body: z.object({
    itemId: z.string().uuid(), qty: z.number().int().min(1).max(100).default(1), method: z.enum(['cash', 'wallet']).default('cash') }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const q = orm(tx);
      const [item] = await q.select().from(canteenItems).where(eq(canteenItems.id, req.body.itemId)).for('update');
      if (!item) throw notFound('Item');
      if (!item.available) throw conflict(`${item.name} is switched off.`);
      if (item.stock < req.body.qty) throw badRequest(`Only ${item.stock} of ${item.name} left.`);
      await q.update(canteenItems).set({ stock: item.stock - req.body.qty }).where(eq(canteenItems.id, item.id));
      const [s] = await q.insert(canteenSales).values({
        schoolId, itemId: item.id, qty: req.body.qty, amountPaise: item.pricePaise * req.body.qty, method: req.body.method,
        soldOn: await todayOf(tx, schoolId), soldBy: authOf(req).userId,
      }).returning({ id: canteenSales.id, amountPaise: canteenSales.amountPaise });
      return { ...s!, left: item.stock - req.body.qty };
    });
    return reply.status(201).send(row);
  });

  app.get('/canteen/summary', { preHandler: manage, schema: { tags, summary: 'Sales of one day: total, payment mix, top items, healthy share', querystring: z.object({ date: isoDate.optional() }) } },
    async (req) => withTenant(req, async (tx) => {
      const date = req.query.date ?? (await todayOf(tx, schoolOf(req)));
      const q = orm(tx);
      const day = eq(canteenSales.soldOn, date);
      const [t] = await q.select({
        totalPaise: sql<number>`coalesce(sum(${canteenSales.amountPaise}), 0)::bigint`,
        orders: sql<number>`count(*)::int`,
        walletPaise: sql<number>`coalesce(sum(${canteenSales.amountPaise}) filter (where ${canteenSales.method} = 'wallet'), 0)::bigint`,
        healthyPaise: sql<number>`coalesce(sum(${canteenSales.amountPaise}) filter (where ${canteenItems.healthy}), 0)::bigint`,
      }).from(canteenSales).innerJoin(canteenItems, eq(canteenItems.id, canteenSales.itemId)).where(day);
      const top = await q.select({ name: canteenItems.name, sold: sql<number>`sum(${canteenSales.qty})::int`, amountPaise: sql<number>`sum(${canteenSales.amountPaise})::bigint` })
        .from(canteenSales).innerJoin(canteenItems, eq(canteenItems.id, canteenSales.itemId)).where(day)
        .groupBy(canteenItems.name).orderBy(desc(sql`sum(${canteenSales.amountPaise})`), asc(canteenItems.name)).limit(5);
      const total = Number(t!.totalPaise);
      return {
        date, totalPaise: total, orders: t!.orders,
        walletPercent: total ? Math.round((100 * Number(t!.walletPaise)) / total) : 0,
        healthyPercent: total ? Math.round((100 * Number(t!.healthyPaise)) / total) : 0,
        top: top.map((x) => ({ ...x, amountPaise: Number(x.amountPaise) })),
      };
    }));

  // ── Pre-orders: placed for a day, worked through as a queue ───────────────
  app.post('/canteen/preorders', { preHandler: manage, schema: { tags, summary: 'Take a pre-order for a student', body: z.object({
    studentId: z.string().uuid(), itemId: z.string().uuid(), qty: z.number().int().min(1).max(20).default(1), forDate: isoDate.optional(), note: z.string().trim().max(120).default('') }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const q = orm(tx);
      const today = await todayOf(tx, schoolId);
      const forDate = req.body.forDate ?? today;
      if (forDate < today) throw badRequest('A pre-order cannot be for a day that has passed.');
      const [st] = await q.select({ id: students.id }).from(students).where(eq(students.id, req.body.studentId));
      if (!st) throw notFound('Student');
      const [item] = await q.select({ id: canteenItems.id, name: canteenItems.name, available: canteenItems.available }).from(canteenItems).where(eq(canteenItems.id, req.body.itemId));
      if (!item) throw notFound('Item');
      if (!item.available) throw conflict(`${item.name} is switched off.`);
      const [o] = await q.insert(canteenPreorders).values({
        schoolId, studentId: st.id, itemId: item.id, qty: req.body.qty, forDate, note: req.body.note, createdBy: authOf(req).userId,
      }).returning({ id: canteenPreorders.id, forDate: canteenPreorders.forDate });
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'canteen.preorder_placed', entity: 'canteen_preorder', entityId: o!.id });
      return { ...o!, item: item.name };
    });
    return reply.status(201).send(row);
  });

  app.get('/canteen/preorders', { preHandler: manage, schema: { tags, summary: 'The queue for a day, with a prep list', querystring: z.object({ date: isoDate.optional() }) } },
    async (req) => withTenant(req, async (tx) => {
      const date = req.query.date ?? (await todayOf(tx, schoolOf(req)));
      const q = orm(tx);
      const items = await q.select({
        id: canteenPreorders.id, qty: canteenPreorders.qty, status: canteenPreorders.status, note: canteenPreorders.note, createdAt: canteenPreorders.createdAt,
        item: canteenItems.name, amountPaise: sql<number>`(${canteenItems.pricePaise} * ${canteenPreorders.qty})::bigint`,
        studentId: students.id, firstName: students.firstName, lastName: students.lastName, sectionLabel: sql<string>`${classes.name} || '-' || ${sections.name}`,
      }).from(canteenPreorders)
        .innerJoin(canteenItems, eq(canteenItems.id, canteenPreorders.itemId))
        .innerJoin(students, eq(students.id, canteenPreorders.studentId))
        .innerJoin(sections, eq(sections.id, students.sectionId))
        .innerJoin(classes, eq(classes.id, sections.classId))
        .where(eq(canteenPreorders.forDate, date)).orderBy(asc(canteenPreorders.createdAt), asc(canteenPreorders.id)).limit(500);
      const rows = items.map((i) => ({ ...i, amountPaise: Number(i.amountPaise) }));
      const prep = new Map<string, number>();
      for (const r of rows) if (r.status === 'placed') prep.set(r.item, (prep.get(r.item) ?? 0) + r.qty);
      return { date, items: rows, prep: [...prep].map(([item, qty]) => ({ item, qty })).sort((a, b) => b.qty - a.qty || a.item.localeCompare(b.item)) };
    }));

  app.post('/canteen/preorders/:id/status', { preHandler: manage, schema: { tags, summary: 'Move a pre-order along: ready, collected or cancelled', params: id, body: z.object({
    status: z.enum(['ready', 'collected', 'cancelled']) }) } },
  async (req) => withTenant(req, async (tx) => {
    const schoolId = schoolOf(req);
    const q = orm(tx);
    const [o] = await q.select().from(canteenPreorders).where(eq(canteenPreorders.id, req.params.id)).for('update');
    if (!o) throw notFound('Pre-order');
    const to = req.body.status;
    const allowed: Record<string, string[]> = { placed: ['ready', 'collected', 'cancelled'], ready: ['collected', 'cancelled'], collected: [], cancelled: [] };
    if (!allowed[o.status]!.includes(to)) throw conflict(`A ${o.status} pre-order cannot be marked ${to}.`);
    const [item] = await q.select().from(canteenItems).where(eq(canteenItems.id, o.itemId)).for('update');
    if (!item) throw notFound('Item');
    if (to === 'collected') {
      if (item.stock < o.qty) throw badRequest(`Only ${item.stock} of ${item.name} left.`);
      await q.update(canteenItems).set({ stock: item.stock - o.qty }).where(eq(canteenItems.id, item.id));
      await q.insert(canteenSales).values({ schoolId, itemId: item.id, qty: o.qty, amountPaise: item.pricePaise * o.qty, method: 'cash', soldOn: await todayOf(tx, schoolId), soldBy: authOf(req).userId });
    }
    await q.update(canteenPreorders).set({ status: to }).where(eq(canteenPreorders.id, o.id));
    if (to === 'ready') {
      const g = await q.select({ userId: guardians.userId }).from(guardians).where(eq(guardians.studentId, o.studentId));
      const userIds = g.map((x) => x.userId).filter((u): u is string => !!u);
      if (userIds.length) await enqueue(tx, schoolId, 'notify', { userIds, kind: 'canteen', title: 'Canteen order is ready', body: `${o.qty} × ${item.name} is ready to collect.`, link: '/home' });
    }
    await audit(tx, req, { schoolId, userId: authOf(req).userId, action: `canteen.preorder_${to}`, entity: 'canteen_preorder', entityId: o.id });
    return { id: o.id, status: to };
  }));
};

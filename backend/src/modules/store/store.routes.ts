import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { assetEvents, assets, maintenanceTickets, poLines, purchaseOrders, purchaseRequests, storeIssues, storeItems } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
const uuid = z.string().uuid();
const todayOf = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);

/** A purchase request above this needs the Principal; below it the store in-charge can approve. */
export const APPROVAL_LIMIT_PAISE = 100_000;
/** Assets lose value in a straight line over this many years. */
const LIFE_YEARS = 10;

const bookValue = (cost: number, purchasedOn: string, today: string) => {
  const years = (Date.parse(today) - Date.parse(purchasedOn)) / (365.25 * 86_400_000);
  return Math.round(cost * Math.max(0, 1 - years / LIFE_YEARS));
};

export const storeRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Store'];
  const store = requirePerm('store.manage');

  // ── Stock ───────────────────────────────────────────────────────────────────
  app.get('/store/items', { preHandler: store, schema: { tags, summary: 'Store items; low ones are marked' } },
    async (req) => withTenant(req, async (tx) => {
      const items = (await orm(tx).select().from(storeItems).orderBy(asc(storeItems.name))).map((i) => ({ ...i, low: i.stock <= i.reorderLevel }));
      return { items, low: items.filter((i) => i.low) };
    }));

  app.post('/store/items', { preHandler: store, schema: { tags, summary: 'Add a store item', body: z.object({
    name: z.string().trim().min(2).max(80), unit: z.string().trim().min(1).max(20).default('pcs'), stock: z.number().int().min(0).max(1_000_000).default(0),
    reorderLevel: z.number().int().min(0).max(1_000_000).default(0), hazard: z.boolean().default(false) }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => {
      const [dup] = await orm(tx).select({ id: storeItems.id }).from(storeItems).where(sql`lower(${storeItems.name}) = lower(${req.body.name})`);
      if (dup) throw conflict('There is already an item with this name.');
      return (await orm(tx).insert(storeItems).values({ schoolId: schoolOf(req), ...req.body }).returning())[0]!;
    });
    return reply.status(201).send(row);
  });

  app.post('/store/issues', { preHandler: store, schema: { tags, summary: 'Issue several items to a department; hazard items go to labs only', body: z.object({
    department: z.string().trim().min(2).max(60), receivedBy: z.string().trim().min(2).max(80),
    lines: z.array(z.object({ itemId: uuid, qty: z.number().int().min(1).max(100_000) })).min(1).max(30) }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    const out = await withTenant(req, async (tx) => {
      const q = orm(tx);
      const ids = [...new Set(b.lines.map((l) => l.itemId))];
      if (ids.length !== b.lines.length) throw badRequest('List each item once.');
      const items = await q.select().from(storeItems).where(inArray(storeItems.id, ids)).orderBy(asc(storeItems.id)).for('update');
      if (items.length !== ids.length) throw notFound('Item');
      const byId = new Map(items.map((i) => [i.id, i]));
      for (const l of b.lines) {
        const i = byId.get(l.itemId)!;
        if (i.hazard && !/lab/i.test(b.department)) throw badRequest(`${i.name} is a hazard item and can only go to a lab.`);
        if (i.stock < l.qty) throw badRequest(`Only ${i.stock} ${i.unit} of ${i.name} in stock.`);
      }
      const low: string[] = [];
      for (const l of b.lines) {
        const i = byId.get(l.itemId)!;
        const left = i.stock - l.qty;
        await q.update(storeItems).set({ stock: left }).where(eq(storeItems.id, i.id));
        await q.insert(storeIssues).values({ schoolId, itemId: i.id, department: b.department, qty: l.qty, receivedBy: b.receivedBy, issuedBy: authOf(req).userId });
        if (left <= i.reorderLevel) low.push(i.name);
      }
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'store.issued', entity: 'store_issue', meta: { department: b.department, lines: b.lines.length } });
      return { issued: b.lines.length, belowReorder: low };
    });
    return reply.status(201).send(out);
  });

  // ── Purchase requests ───────────────────────────────────────────────────────
  app.get('/store/requests', { preHandler: store, schema: { tags, summary: 'Purchase requests, pending first' } },
    async (req) => withTenant(req, async (tx) => (await orm(tx).select().from(purchaseRequests).orderBy(desc(sql`${purchaseRequests.status} = 'pending'`), desc(purchaseRequests.createdAt), asc(purchaseRequests.id)).limit(100))
      .map((r) => ({ ...r, approver: r.estPaise > APPROVAL_LIMIT_PAISE ? 'Principal' : 'Store in-charge' }))));

  app.post('/store/requests', { preHandler: store, schema: { tags, summary: 'Ask to buy something', body: z.object({
    itemName: z.string().trim().min(2).max(80), qty: z.number().int().min(1).max(1_000_000), estPaise: z.number().int().min(0).max(100_000_000), neededBy: isoDate.optional(), reason: z.string().trim().max(200).default('') }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => {
      const [r] = await orm(tx).insert(purchaseRequests).values({ schoolId: schoolOf(req), ...req.body, neededBy: req.body.neededBy ?? null, requestedBy: authOf(req).userId }).returning();
      return { ...r!, approver: r!.estPaise > APPROVAL_LIMIT_PAISE ? 'Principal' : 'Store in-charge' };
    });
    return reply.status(201).send(row);
  });

  app.post('/store/requests/:id/decide', { preHandler: store, schema: { tags, summary: 'Approve or reject; above the limit only the Principal may', params: id, body: z.object({ decision: z.enum(['approved', 'rejected']) }) } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const [r] = await orm(tx).select().from(purchaseRequests).where(eq(purchaseRequests.id, req.params.id));
      if (!r) throw notFound('Request');
      if (r.estPaise > APPROVAL_LIMIT_PAISE && !a.permissions.has('audit.read')) throw forbidden('This amount needs the Principal.');
      if (r.requestedBy === a.userId && !a.permissions.has('audit.read')) throw forbidden('You cannot approve your own request.');
      const [row] = await orm(tx).update(purchaseRequests).set({ status: req.body.decision, decidedBy: a.userId }).where(and(eq(purchaseRequests.id, r.id), eq(purchaseRequests.status, 'pending'))).returning();
      if (!row) throw conflict('This request was already decided.');
      await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: `store.request_${req.body.decision}`, entity: 'purchase_request', entityId: row.id });
      return row;
    }));

  // ── Purchase orders and goods receipt ───────────────────────────────────────
  app.get('/store/pos', { preHandler: store, schema: { tags, summary: 'Purchase orders with what has arrived' } },
    async (req) => withTenant(req, async (tx) => {
      const pos = await orm(tx).select().from(purchaseOrders).orderBy(desc(purchaseOrders.orderedOn), asc(purchaseOrders.id)).limit(50);
      const lines = pos.length ? await orm(tx).select().from(poLines).where(inArray(poLines.poId, pos.map((p) => p.id))).orderBy(asc(poLines.itemName), asc(poLines.id)) : [];
      return pos.map((p) => ({ ...p, lines: lines.filter((l) => l.poId === p.id) }));
    }));

  app.post('/store/pos', { preHandler: store, schema: { tags, summary: 'Record a purchase order', body: z.object({
    number: z.string().trim().min(3).max(30), vendor: z.string().trim().min(2).max(80),
    lines: z.array(z.object({ itemName: z.string().trim().min(2).max(80), qty: z.number().int().min(1).max(1_000_000), unitPaise: z.number().int().min(0).max(100_000_000).default(0) })).min(1).max(40) }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const [dup] = await orm(tx).select({ id: purchaseOrders.id }).from(purchaseOrders).where(eq(purchaseOrders.number, req.body.number));
      if (dup) throw conflict('This PO number is already recorded.');
      const [po] = await orm(tx).insert(purchaseOrders).values({ schoolId, number: req.body.number, vendor: req.body.vendor, orderedOn: await todayOf(tx, schoolId) }).returning();
      await orm(tx).insert(poLines).values(req.body.lines.map((l) => ({ schoolId, poId: po!.id, itemName: l.itemName, orderedQty: l.qty, unitPaise: l.unitPaise })));
      return po!;
    });
    return reply.status(201).send(row);
  });

  app.post('/store/pos/:id/grn', { preHandler: store, schema: { tags, summary: 'Goods receipt: what arrived now. The bill is paid for what was received, not what was ordered', params: id,
    body: z.object({ lines: z.array(z.object({ lineId: uuid, received: z.number().int().min(0).max(1_000_000) })).min(1).max(40) }) } },
  async (req) => withTenant(req, async (tx) => {
    const q = orm(tx);
    const [po] = await q.select().from(purchaseOrders).where(eq(purchaseOrders.id, req.params.id)).for('update');
    if (!po) throw notFound('Purchase order');
    if (po.status === 'closed') throw conflict('This order is already fully received.');
    const lines = await q.select().from(poLines).where(eq(poLines.poId, po.id)).for('update');
    const byId = new Map(lines.map((l) => [l.id, l]));
    for (const r of req.body.lines) {
      const l = byId.get(r.lineId);
      if (!l) throw notFound('Order line');
      if (l.receivedQty + r.received > l.orderedQty) throw badRequest(`${l.itemName}: more than ordered (${l.orderedQty - l.receivedQty} still to come).`);
    }
    for (const r of req.body.lines) {
      const l = byId.get(r.lineId)!;
      l.receivedQty += r.received;
      await q.update(poLines).set({ receivedQty: l.receivedQty }).where(eq(poLines.id, l.id));
    }
    const done = lines.every((l) => l.receivedQty === l.orderedQty);
    await q.update(purchaseOrders).set({ status: done ? 'closed' : 'partial' }).where(eq(purchaseOrders.id, po.id));
    await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'store.grn', entity: 'purchase_order', entityId: po.id });
    return { status: done ? 'closed' : 'partial', payablePaise: lines.reduce((s, l) => s + l.receivedQty * l.unitPaise, 0), short: lines.filter((l) => l.receivedQty < l.orderedQty).map((l) => ({ itemName: l.itemName, missing: l.orderedQty - l.receivedQty })) };
  }));

  // ── Assets ──────────────────────────────────────────────────────────────────
  app.post('/store/assets', { preHandler: store, schema: { tags, summary: 'Register an asset with its QR tag', body: z.object({
    tag: z.string().trim().min(3).max(30), name: z.string().trim().min(2).max(80), location: z.string().trim().max(80).default(''),
    costPaise: z.number().int().min(0).max(1_000_000_000), purchasedOn: isoDate, warrantyUntil: isoDate.optional() }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => {
      const tag = req.body.tag.toUpperCase();
      const [dup] = await orm(tx).select({ id: assets.id }).from(assets).where(eq(assets.tag, tag));
      if (dup) throw conflict('This tag is already in use.');
      return (await orm(tx).insert(assets).values({ schoolId: schoolOf(req), ...req.body, tag, warrantyUntil: req.body.warrantyUntil ?? null }).returning())[0]!;
    });
    return reply.status(201).send(row);
  });

  app.get('/store/assets/by-tag/:tag', { preHandler: store, schema: { tags, summary: 'Look up an asset by its scanned tag', params: z.object({ tag: z.string().trim().min(3).max(30) }) } },
    async (req) => withTenant(req, async (tx) => {
      const today = await todayOf(tx, schoolOf(req));
      const [a] = await orm(tx).select().from(assets).where(eq(assets.tag, req.params.tag.toUpperCase()));
      if (!a) throw notFound('Asset');
      const history = await orm(tx).select().from(assetEvents).where(eq(assetEvents.assetId, a.id)).orderBy(desc(assetEvents.onDate), desc(assetEvents.id)).limit(30);
      return { ...a, bookValuePaise: bookValue(a.costPaise, a.purchasedOn, today), warrantyEnded: a.warrantyUntil ? a.warrantyUntil < today : null, history };
    }));

  app.post('/store/assets/:id/move', { preHandler: store, schema: { tags, summary: 'Move an asset to another place', params: id, body: z.object({ location: z.string().trim().min(2).max(80) }) } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      const [a] = await q.update(assets).set({ location: req.body.location }).where(eq(assets.id, req.params.id)).returning();
      if (!a) throw notFound('Asset');
      await q.insert(assetEvents).values({ schoolId: schoolOf(req), assetId: a.id, note: `Moved to ${req.body.location}`, onDate: await todayOf(tx, schoolOf(req)), createdBy: authOf(req).userId });
      return a;
    }));

  app.post('/store/assets/:id/service', { preHandler: store, schema: { tags, summary: 'Record a repair or service', params: id, body: z.object({ note: z.string().trim().min(3).max(200), costPaise: z.number().int().min(0).max(100_000_000).default(0) }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        const [a] = await orm(tx).select({ id: assets.id }).from(assets).where(eq(assets.id, req.params.id));
        if (!a) throw notFound('Asset');
        await orm(tx).update(assets).set({ status: 'in_use' }).where(eq(assets.id, a.id));
        return (await orm(tx).insert(assetEvents).values({ schoolId, assetId: a.id, ...req.body, onDate: await todayOf(tx, schoolId), createdBy: authOf(req).userId }).returning())[0]!;
      });
      return reply.status(201).send(row);
    });

  // ── Maintenance tickets (from assets and from the patrol) ───────────────────
  app.get('/store/tickets', { preHandler: store, schema: { tags, summary: 'Maintenance tickets, open first' } },
    async (req) => withTenant(req, (tx) => orm(tx).select().from(maintenanceTickets).orderBy(asc(maintenanceTickets.status), desc(maintenanceTickets.createdAt), asc(maintenanceTickets.id)).limit(100)));

  app.post('/store/tickets', { preHandler: store, schema: { tags, summary: 'Raise a ticket, optionally for an asset (which is then marked as under repair)', body: z.object({
    title: z.string().trim().min(3).max(120), detail: z.string().trim().max(500).default(''), assetId: uuid.optional() }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => {
      if (req.body.assetId) {
        const [a] = await orm(tx).update(assets).set({ status: 'repair' }).where(eq(assets.id, req.body.assetId)).returning({ id: assets.id });
        if (!a) throw notFound('Asset');
      }
      return (await orm(tx).insert(maintenanceTickets).values({ schoolId: schoolOf(req), title: req.body.title, detail: req.body.detail, assetId: req.body.assetId ?? null, source: req.body.assetId ? 'asset' : 'manual', createdBy: authOf(req).userId }).returning())[0]!;
    });
    return reply.status(201).send(row);
  });

  app.post('/store/tickets/:id/done', { preHandler: store, schema: { tags, summary: 'Close a ticket', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [row] = await orm(tx).update(maintenanceTickets).set({ status: 'done' }).where(and(eq(maintenanceTickets.id, req.params.id), eq(maintenanceTickets.status, 'open'))).returning();
      if (!row) throw notFound('Open ticket');
      return row;
    }));
};

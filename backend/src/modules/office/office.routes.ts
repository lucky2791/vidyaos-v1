import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, forbidden, notFound } from '../../core/errors.js';
import { audit, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { callLogs, foundItems, lostReports, pettyCash, vehicleLogs } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
const todayOf = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);

/** Cash the counter may hold, and the balance at which it should be topped up. */
export const PETTY_LIMIT_PAISE = 1_500_000;
export const PETTY_REORDER_PAISE = 300_000;
/** A vehicle is due for service this many km after the last one. */
export const SERVICE_EVERY_KM = 10_000;

const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3));

export const officeRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Front office'];
  const office = requirePerm('office.manage');
  const cash = requirePerm('pettycash.manage');
  const fleet = requirePerm('transport.manage');

  // ── Call log ────────────────────────────────────────────────────────────────
  app.get('/office/calls', { preHandler: office, schema: { tags, summary: 'Calls of a day with counts', querystring: z.object({ date: isoDate.optional() }) } },
    async (req) => withTenant(req, async (tx) => {
      const tz = (await getSettings(tx, schoolOf(req), ['school.timezone']))['school.timezone'];
      const date = req.query.date ?? todayIn(tz);
      const day = sql`(${callLogs.createdAt} at time zone ${tz})::date = ${date}::date`;
      const items = await orm(tx).select({ id: callLogs.id, caller: callLogs.caller, phone: callLogs.phone, purpose: callLogs.purpose, status: callLogs.status, note: callLogs.note, createdAt: callLogs.createdAt })
        .from(callLogs).where(day).orderBy(desc(callLogs.createdAt), asc(callLogs.id)).limit(200);
      return { date, items, calls: items.length, missed: items.filter((c) => c.status === 'missed').length, leads: items.filter((c) => c.status === 'lead').length };
    }));

  app.post('/office/calls', { preHandler: office, schema: { tags, summary: 'Log a call', body: z.object({
    caller: z.string().trim().min(1).max(80), phone: z.string().trim().max(20).default(''), purpose: z.enum(['admission', 'fees', 'transport', 'complaint', 'other']),
    status: z.enum(['done', 'lead', 'later', 'missed']).default('done'), note: z.string().trim().max(300).default('') }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => (await orm(tx).insert(callLogs).values({ schoolId: schoolOf(req), ...req.body, loggedBy: authOf(req).userId }).returning())[0]!);
    return reply.status(201).send(row);
  });

  // ── Lost and found ──────────────────────────────────────────────────────────
  app.get('/office/found', { preHandler: office, schema: { tags, summary: 'Found items, with open lost reports that look like a match' } },
    async (req) => withTenant(req, async (tx) => {
      const items = await orm(tx).select().from(foundItems).orderBy(asc(foundItems.status), desc(foundItems.foundOn), asc(foundItems.id)).limit(200);
      const lost = await orm(tx).select().from(lostReports).where(eq(lostReports.closed, false)).orderBy(desc(lostReports.reportedOn)).limit(200);
      // A plain word match, not a guess by a model: a person confirms every match.
      const matches = items.filter((f) => f.status === 'unclaimed').flatMap((f) => {
        const fw = words(f.description);
        return lost.filter((l) => [...words(l.description)].some((w) => fw.has(w))).map((l) => ({ foundId: f.id, found: f.description, lostId: l.id, lost: l.description, reporter: l.reporter, phone: l.phone }));
      });
      return { items, matches };
    }));

  app.post('/office/found', { preHandler: office, schema: { tags, summary: 'Record a found item', body: z.object({
    description: z.string().trim().min(3).max(200), place: z.string().trim().max(80).default(''), foundOn: isoDate.optional() }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => (await orm(tx).insert(foundItems).values({
      schoolId, description: req.body.description, place: req.body.place, foundOn: req.body.foundOn ?? (await todayOf(tx, schoolId)), createdBy: authOf(req).userId }).returning())[0]!);
    return reply.status(201).send(row);
  });

  app.post('/office/lost', { preHandler: office, schema: { tags, summary: 'Record something a parent reported lost', body: z.object({
    description: z.string().trim().min(3).max(200), reporter: z.string().trim().min(2).max(80), phone: z.string().trim().max(20).default('') }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => (await orm(tx).insert(lostReports).values({ schoolId, ...req.body, reportedOn: await todayOf(tx, schoolId) }).returning())[0]!);
    return reply.status(201).send(row);
  });

  app.post('/office/found/:id/status', { preHandler: office, schema: { tags, summary: 'Mark owner told or claimed', params: id, body: z.object({
    status: z.enum(['owner_told', 'claimed']), claimedBy: z.string().trim().max(80).optional() }).refine((b) => b.status !== 'claimed' || !!b.claimedBy, 'Say who collected it') } },
  async (req) => withTenant(req, async (tx) => {
    const [row] = await orm(tx).update(foundItems).set({ status: req.body.status, claimedBy: req.body.claimedBy ?? null })
      .where(and(eq(foundItems.id, req.params.id), sql`${foundItems.status} <> 'claimed'`)).returning();
    if (!row) throw notFound('Open found item');
    return row;
  }));

  // ── Petty cash ──────────────────────────────────────────────────────────────
  app.get('/office/petty-cash', { preHandler: cash, schema: { tags, summary: 'Balance, this month\'s spending and recent entries' } },
    async (req) => withTenant(req, async (tx) => {
      const month = (await todayOf(tx, schoolOf(req))).slice(0, 7);
      const [t] = await orm(tx).select({
        balance: sql<number>`coalesce(sum(case when ${pettyCash.kind} = 'topup' then ${pettyCash.amountPaise} else -${pettyCash.amountPaise} end), 0)::bigint`,
        spent: sql<number>`coalesce(sum(${pettyCash.amountPaise}) filter (where ${pettyCash.kind} = 'spend' and to_char(${pettyCash.entryDate}, 'YYYY-MM') = ${month}), 0)::bigint`,
        entries: sql<number>`count(*) filter (where to_char(${pettyCash.entryDate}, 'YYYY-MM') = ${month})::int`,
      }).from(pettyCash);
      const items = await orm(tx).select().from(pettyCash).orderBy(desc(pettyCash.entryDate), desc(pettyCash.createdAt), asc(pettyCash.id)).limit(60);
      const balance = Number(t!.balance);
      return { limitPaise: PETTY_LIMIT_PAISE, reorderAtPaise: PETTY_REORDER_PAISE, balancePaise: balance, spentThisMonthPaise: Number(t!.spent), entriesThisMonth: t!.entries, low: balance <= PETTY_REORDER_PAISE, items };
    }));

  app.post('/office/petty-cash', { preHandler: cash, schema: { tags, summary: 'Add a spend (bill number required) or a top-up', body: z.object({
    kind: z.enum(['spend', 'topup']), head: z.string().trim().min(2).max(40), amountPaise: z.number().int().min(100).max(PETTY_LIMIT_PAISE),
    billRef: z.string().trim().min(1).max(40).optional(), note: z.string().trim().max(200).default('') }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      if (b.kind === 'spend' && !b.billRef) throw badRequest('Every spend needs a bill number.');
      await orm(tx).execute(sql`select pg_advisory_xact_lock(hashtext(${'pettycash:' + schoolId}))`);
      const [t] = await orm(tx).select({ balance: sql<number>`coalesce(sum(case when ${pettyCash.kind} = 'topup' then ${pettyCash.amountPaise} else -${pettyCash.amountPaise} end), 0)::bigint` }).from(pettyCash);
      const after = Number(t!.balance) + (b.kind === 'topup' ? b.amountPaise : -b.amountPaise);
      if (after < 0) throw badRequest('This is more than the cash in hand.');
      if (after > PETTY_LIMIT_PAISE) throw badRequest('The counter cannot hold more than its limit.');
      const [e] = await orm(tx).insert(pettyCash).values({
        schoolId, kind: b.kind, head: b.head, amountPaise: b.amountPaise, billRef: b.billRef ?? null, note: b.note, entryDate: await todayOf(tx, schoolId), createdBy: authOf(req).userId }).returning();
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: `pettycash.${b.kind}`, entity: 'petty_cash', entityId: e!.id, meta: { amountPaise: b.amountPaise } });
      return { ...e!, balancePaise: after };
    });
    return reply.status(201).send(row);
  });

  // ── Fuel and service log ────────────────────────────────────────────────────
  app.get('/transport/fuel', { preHandler: fleet, schema: { tags, summary: 'Fuel and service history of a vehicle with mileage and cost per km', querystring: z.object({ vehicleNo: z.string().trim().min(3).max(20) }) } },
    async (req) => withTenant(req, async (tx) => {
      const rows = await orm(tx).select().from(vehicleLogs).where(eq(vehicleLogs.vehicleNo, req.query.vehicleNo.toUpperCase())).orderBy(asc(vehicleLogs.onDate), asc(vehicleLogs.odometerKm), asc(vehicleLogs.id));
      // Mileage of a fill = km since the previous fill over the litres put in now.
      const fuel = rows.filter((r) => r.kind === 'fuel');
      const weekly = fuel.slice(1).map((r, i) => {
        const km = r.odometerKm - fuel[i]!.odometerKm;
        const litres = Number(r.litres);
        return { onDate: r.onDate, kmPerLitre: km > 0 ? Math.round((10 * km) / litres) / 10 : null, costPerKmPaise: km > 0 ? Math.round(r.amountPaise / km) : null };
      }).filter((w) => w.kmPerLitre !== null);
      const last = weekly.at(-1) ?? null;
      const lastService = rows.filter((r) => r.kind === 'service').at(-1);
      const odo = rows.at(-1)?.odometerKm ?? 0;
      return {
        vehicleNo: req.query.vehicleNo.toUpperCase(), odometerKm: odo, kmPerLitre: last?.kmPerLitre ?? null, costPerKmPaise: last?.costPerKmPaise ?? null, trend: weekly.slice(-8),
        nextServiceInKm: lastService ? Math.max(0, lastService.odometerKm + SERVICE_EVERY_KM - odo) : null,
        entries: rows.slice().reverse().slice(0, 40),
      };
    }));

  app.post('/transport/fuel', { preHandler: fleet, schema: { tags, summary: 'Add a fuel fill or a service', body: z.object({
    vehicleNo: z.string().trim().min(3).max(20), kind: z.enum(['fuel', 'service']), onDate: isoDate.optional(), odometerKm: z.number().int().min(0).max(2_000_000),
    litres: z.number().positive().max(500).optional(), amountPaise: z.number().int().min(0).max(100_000_000), note: z.string().trim().max(200).default('') }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    if (b.kind === 'fuel' && !b.litres) throw badRequest('Say how many litres.');
    const row = await withTenant(req, async (tx) => {
      const vehicleNo = b.vehicleNo.toUpperCase();
      const [prev] = await orm(tx).select({ odo: sql<number>`max(${vehicleLogs.odometerKm})::int` }).from(vehicleLogs).where(eq(vehicleLogs.vehicleNo, vehicleNo));
      if (prev?.odo != null && b.odometerKm < prev.odo) throw badRequest(`The odometer cannot go back (last reading ${prev.odo} km).`);
      const [e] = await orm(tx).insert(vehicleLogs).values({
        schoolId, vehicleNo, kind: b.kind, onDate: b.onDate ?? (await todayOf(tx, schoolId)), odometerKm: b.odometerKm, litres: b.litres ?? null, amountPaise: b.amountPaise, note: b.note, createdBy: authOf(req).userId }).returning();
      return e!;
    });
    return reply.status(201).send(row);
  });
};

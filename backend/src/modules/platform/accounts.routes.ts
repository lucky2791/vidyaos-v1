import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { authOf, requirePlatform } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { audit, isoDate, todayIn, toCsv } from '../../core/util.js';
import { addDaysTo } from '../../core/subscription.js';
import { gstPercent } from '../public/signup.service.js';
import { applySubscriptionPayment } from '../schools/subscription.service.js';
import { issueInvoice, renderTaxInvoice, sellerProfile, type InvoiceData } from '../schools/taxinvoice.js';
import { and, asc, between, count, eq, isNotNull, lte, sql } from 'drizzle-orm';
import { orm, report } from '../../core/orm.js';
import { platformInvoices, plans, schools, students, subscriptionPayments } from '../../db/schema.js';

/** VidyaOS's own books: what schools paid for their plans, the GST on it, and who renews next. */
const TZ = 'Asia/Kolkata';
const format = z.enum(['json', 'csv']).default('json');
const range = z.object({ from: isoDate.optional(), to: isoDate.optional(), format });

function csv(reply: FastifyReply, name: string, rows: Record<string, unknown>[], columns: [string, string][]) {
  return reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${name}.csv"`)
    .send(toCsv(rows, columns.map(([key, label]) => ({ key, label }))));
}

/** The asked dates; by default the financial year so far, which starts on 1 April. */
function period(q: { from?: string; to?: string }) {
  const to = q.to ?? todayIn(TZ);
  const year = Number(to.slice(5, 7)) >= 4 ? Number(to.slice(0, 4)) : Number(to.slice(0, 4)) - 1;
  const from = q.from ?? `${year}-04-01`;
  if (from > to) throw badRequest('The "from" date is after the "to" date.');
  return { from, to };
}

interface Receipt {
  id: string; source: 'signup' | 'renewal'; date: string; schoolId: string | null; school: string; plan: string; cycle: string; students: number;
  mode: string; reference: string; basePaise: number; gstPaise: number; amountPaise: number; test: boolean; invoiceId: string | null; invoiceNo: string | null;
}

// Website purchases and renewals together, so it is written as SQL.
const receipts = (tx: Tx, from: string, to: string) => report<Receipt>(tx, sql`
  select x.*, v.id as invoice_id, v.number as invoice_no from (
    select o.id, 'signup' as source, (o.paid_at at time zone ${TZ})::date as date, o.school_id, coalesce(s.name, o.school->>'name') as school,
      o.plan_key as plan, o.cycle, o.students, coalesce(o.gateway, '') as mode, coalesce(o.gateway_payment_id, '') as reference,
      o.base_paise, o.gst_paise, o.amount_paise, coalesce(o.gateway = 'mock', false) as test
    from signup_orders o left join schools s on s.id = o.school_id where o.status = 'provisioned' and o.amount_paise > 0 and o.paid_at is not null
    union all
    select p.id, 'renewal', (p.paid_at at time zone ${TZ})::date, p.school_id, s.name, p.plan_key, p.cycle, p.students,
      coalesce(p.method, p.gateway), coalesce(p.reference, p.gateway_payment_id, ''), p.base_paise, p.gst_paise, p.amount_paise, p.gateway = 'mock'
    from subscription_payments p join schools s on s.id = p.school_id where p.status = 'paid'
  ) x left join platform_invoices v on v.source = x.source and v.source_id = x.id
  where x.date between ${from} and ${to} order by x.date desc, x.school`);

function group(rows: Receipt[], key: (r: Receipt) => string) {
  const map = new Map<string, { name: string; count: number; basePaise: number; gstPaise: number; amountPaise: number }>();
  for (const r of rows) {
    const name = key(r);
    const t = map.get(name) ?? { name, count: 0, basePaise: 0, gstPaise: 0, amountPaise: 0 };
    t.count += 1; t.basePaise += r.basePaise; t.gstPaise += r.gstPaise; t.amountPaise += r.amountPaise;
    map.set(name, t);
  }
  return [...map.values()];
}

export const platformAccountsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requirePlatform);
  const tags = ['Platform console'];

  app.get('/platform/accounts', { schema: { tags, summary: 'Plan money actually received. Test payments are listed but not counted.', querystring: range } }, async (req, reply) => {
    const p = period(req.query);
    const items = await db.system((tx) => receipts(tx, p.from, p.to));
    if (req.query.format === 'csv') {
      return csv(reply, `plan-receipts-${p.from}-to-${p.to}`, items.map((i) => ({ ...i, base: i.basePaise / 100, gst: i.gstPaise / 100, amount: i.amountPaise / 100, testPayment: i.test ? 'test' : '' })), [
        ['date', 'date'], ['school', 'school'], ['source', 'type'], ['plan', 'plan'], ['cycle', 'cycle'], ['students', 'students'], ['mode', 'mode'], ['reference', 'reference'],
        ['base', 'taxable_inr'], ['gst', 'gst_inr'], ['amount', 'total_inr'], ['invoiceNo', 'tax_invoice'], ['testPayment', 'test'],
      ]);
    }
    const real = items.filter((i) => !i.test);
    return {
      ...p,
      total: group(real, () => 'all')[0] ?? { name: 'all', count: 0, basePaise: 0, gstPaise: 0, amountPaise: 0 },
      byMonth: group(real, (r) => r.date.slice(0, 7)).sort((a, b) => a.name.localeCompare(b.name)),
      byPlan: group(real, (r) => r.plan).sort((a, b) => b.amountPaise - a.amountPaise),
      withoutInvoice: real.filter((i) => !i.invoiceId).length,
      tests: items.length - real.length,
      items,
    };
  });

  app.get('/platform/accounts/gst', { schema: { tags, summary: 'GST register: every tax invoice raised between two dates', querystring: range } }, async (req, reply) => {
    const p = period(req.query);
    const rows = await db.system((tx) => orm(tx)
      .select({ id: platformInvoices.id, number: platformInvoices.number, issuedOn: platformInvoices.issuedOn, data: platformInvoices.data })
      .from(platformInvoices).where(between(platformInvoices.issuedOn, p.from, p.to))
      .orderBy(asc(platformInvoices.issuedOn), asc(platformInvoices.number))) as { id: string; number: string; issuedOn: string; data: InvoiceData }[];
    const items = rows.map((r) => ({
      id: r.id, number: r.number, date: r.issuedOn, buyer: r.data.buyer.name, state: r.data.buyer.state, sellerGstin: r.data.seller.gstin, sac: r.data.seller.sac,
      basePaise: r.data.basePaise, cgstPaise: r.data.cgstPaise, sgstPaise: r.data.sgstPaise, igstPaise: r.data.igstPaise, totalPaise: r.data.totalPaise,
      gstPercent: r.data.gstPercent, test: r.data.test,
    }));
    const real = items.filter((i) => !i.test);
    if (req.query.format === 'csv') {
      return csv(reply, `gst-register-${p.from}-to-${p.to}`, real.map((i) => ({ ...i, base: i.basePaise / 100, cgst: i.cgstPaise / 100, sgst: i.sgstPaise / 100, igst: i.igstPaise / 100, total: i.totalPaise / 100 })), [
        ['number', 'invoice_no'], ['date', 'date'], ['buyer', 'buyer'], ['state', 'place_of_supply'], ['sac', 'sac'], ['gstPercent', 'rate_percent'],
        ['base', 'taxable_inr'], ['cgst', 'cgst_inr'], ['sgst', 'sgst_inr'], ['igst', 'igst_inr'], ['total', 'total_inr'],
      ]);
    }
    const sum = (k: 'basePaise' | 'cgstPaise' | 'sgstPaise' | 'igstPaise' | 'totalPaise') => real.reduce((t, i) => t + i[k], 0);
    return { ...p, total: { basePaise: sum('basePaise'), cgstPaise: sum('cgstPaise'), sgstPaise: sum('sgstPaise'), igstPaise: sum('igstPaise'), totalPaise: sum('totalPaise') }, items };
  });

  app.get('/platform/accounts/invoices/:id.pdf', { schema: { tags, summary: 'A tax invoice of any school', params: z.object({ id: z.string().uuid() }) } }, async (req, reply) => {
    const [inv] = await db.system((tx) => orm(tx).select({ number: platformInvoices.number, issuedOn: platformInvoices.issuedOn, data: platformInvoices.data })
      .from(platformInvoices).where(eq(platformInvoices.id, req.params.id)));
    if (!inv) throw notFound('Invoice');
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `inline; filename="${String(inv.number).replace(/\//g, '-')}.pdf"`).send(await renderTaxInvoice(inv));
  });

  app.get('/platform/accounts/renewals', { schema: { tags, summary: 'Schools whose paid period ends within 60 days or is over' } }, async () => db.system(async (tx) => {
    const today = todayIn(TZ);
    const q = orm(tx);
    const enrolled = q.select({ n: count() }).from(students).where(and(eq(students.schoolId, schools.id), eq(students.status, 'active')));
    const items = await q.select({
      id: schools.id, name: schools.name, code: schools.code, plan: sql<string>`${plans.name}`, paidUntil: schools.paidUntil,
      phone: schools.phone, email: schools.email, students: sql<number>`${enrolled}`.mapWith(Number),
    }).from(schools).innerJoin(plans, eq(plans.key, schools.plan))
      .where(and(eq(schools.status, 'active'), isNotNull(schools.paidUntil), lte(schools.paidUntil, addDaysTo(today, 60))))
      .orderBy(asc(schools.paidUntil));
    return { today, items };
  }));

  app.post('/platform/schools/:id/payments', {
    schema: {
      tags, summary: 'Record a plan payment taken by cheque, bank transfer, UPI or cash; extends the paid period and raises the tax invoice',
      params: z.object({ id: z.string().uuid() }),
      body: z.object({
        plan: z.string().regex(/^[a-z0-9_]{2,30}$/), cycle: z.enum(['monthly', 'yearly']), students: z.number().int().min(1).max(1_000_000),
        /** What was received, GST included. */
        amountPaise: z.number().int().min(100).max(1_000_000_000),
        method: z.enum(['cash', 'cheque', 'bank_transfer', 'upi']), reference: z.string().trim().max(80).default(''), paidOn: isoDate,
      }),
    },
  }, async (req, reply) => {
    const b = req.body;
    if (b.method !== 'cash' && !b.reference) throw badRequest('Enter the cheque or transaction reference.');
    if (b.paidOn > todayIn(TZ)) throw badRequest('The date cannot be in the future.');
    const result = await db.system(async (tx) => {
      const q = orm(tx);
      const [school] = await q.select({ id: schools.id }).from(schools).where(eq(schools.id, req.params.id)).for('update');
      if (!school) throw notFound('School');
      const [plan] = await q.select({ key: plans.key }).from(plans).where(eq(plans.key, b.plan));
      if (!plan) throw notFound('Plan');
      if (b.reference) {
        const [same] = await q.select({ id: subscriptionPayments.id }).from(subscriptionPayments).where(and(
          eq(subscriptionPayments.schoolId, req.params.id), eq(subscriptionPayments.gateway, 'offline'),
          eq(subscriptionPayments.method, b.method), eq(subscriptionPayments.reference, b.reference)));
        if (same) throw conflict('A payment with this reference is already recorded for this school.');
      }
      const percent = await gstPercent(tx);
      const base = Math.round((b.amountPaise * 100) / (100 + percent));
      const orderId = `off_${randomUUID()}`;
      await q.insert(subscriptionPayments).values({
        schoolId: req.params.id, planKey: b.plan, cycle: b.cycle, students: b.students, basePaise: base, gstPaise: b.amountPaise - base,
        amountPaise: b.amountPaise, gateway: 'offline', gatewayOrderId: orderId, method: b.method, reference: b.reference || null, recordedBy: authOf(req).userId,
      });
      const applied = await applySubscriptionPayment(tx, orderId, orderId);
      await q.update(subscriptionPayments).set({ paidAt: sql`(${b.paidOn}::date + time '12:00') at time zone ${TZ}` })
        .where(eq(subscriptionPayments.gatewayOrderId, orderId));
      await audit(tx, req, { schoolId: req.params.id, userId: authOf(req).userId, action: 'platform.offline_payment', entity: 'school', entityId: req.params.id, meta: { ...b } });
      return { paidUntil: applied!.paidUntil };
    });
    return reply.status(201).send(result);
  });

  app.post('/platform/accounts/invoices/issue-missing', {
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    schema: { tags, summary: 'Raise tax invoices for real payments that have none (for example, taken before the GSTIN was saved). Dated today.' },
  }, async (req) => db.system(async (tx) => {
    const seller = await sellerProfile(tx);
    if (!seller.gstin || !seller.name) throw badRequest('Save the company name and GSTIN under Plans & sales first.');
    const all = await receipts(tx, '2000-01-01', todayIn(TZ));
    let issued = 0;
    for (const r of [...all].reverse()) {
      if (r.test || r.invoiceId || !r.schoolId || r.basePaise <= 0) continue;
      const done = await issueInvoice(tx, {
        schoolId: r.schoolId, source: r.source, sourceId: r.id, basePaise: r.basePaise, gstPaise: r.gstPaise, paymentId: r.reference, test: false,
        description: `VidyaOS ${r.plan} plan, ${r.students} students, paid on ${r.date}`,
      });
      if (done) issued += 1;
    }
    if (issued) await audit(tx, req, { schoolId: null, userId: authOf(req).userId, action: 'platform.invoices_issued', entity: 'plan', meta: { issued } });
    return { issued };
  }));
};

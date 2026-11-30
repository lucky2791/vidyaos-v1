import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { AppError, badRequest, notFound } from '../../core/errors.js';
import { subscriptionState } from '../../core/subscription.js';
import { audit, todayIn } from '../../core/util.js';
import { encrypt, runtimeConfig } from '../integrations/integrations.service.js';
import { gstPercent, quote, signupGateway } from '../public/signup.service.js';
import { applySubscriptionPayment } from './subscription.service.js';
import { renderTaxInvoice } from './taxinvoice.js';
import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { platformInvoices, plans, schoolGateways, schools, settings, students, subscriptionPayments, users } from '../../db/schema.js';

/** A school's own payment account for fees, and its VidyaOS plan. */
export const schoolMoneyRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requirePerm('settings.write'));

  // ── Online fee payments: the school's own Razorpay or Cashfree account ──
  const gatewayTags = ['School payment account'];
  type Saved = { provider: 'razorpay' | 'cashfree'; mode: string; keyId: string; webhookSecret: string | null };
  const view = (schoolId: string, row?: Saved) => ({
    configured: !!row, provider: row?.provider ?? 'razorpay', mode: row?.mode ?? 'sandbox', keyId: row?.keyId ?? null, hasWebhookSecret: !!row?.webhookSecret,
    webhookUrls: Object.fromEntries(['razorpay', 'cashfree'].map((p) => [p, `${config.PUBLIC_APP_URL}/api/payments/webhook/${p}/${schoolId}`])),
  });
  const current = async (tx: Parameters<Parameters<typeof withTenant>[1]>[0]) => (await orm(tx)
    .select({ provider: schoolGateways.provider, mode: schoolGateways.mode, keyId: schoolGateways.keyId, webhookSecret: schoolGateways.webhookSecret })
    .from(schoolGateways).where(eq(schoolGateways.schoolId, sql`app_school_id()`))) as Saved[];

  app.get('/school/payment-account', { schema: { tags: gatewayTags, summary: 'The school\'s own payment account (secrets are never returned)' } },
    async (req) => { const id = schoolOf(req); return withTenant(req, async (tx) => view(id, (await current(tx))[0])); });

  app.put('/school/payment-account', {
    schema: {
      tags: gatewayTags, summary: 'Save the school\'s Razorpay or Cashfree keys; leave a secret empty to keep the saved one',
      body: z.object({
        provider: z.enum(['razorpay', 'cashfree']).default('razorpay'),
        mode: z.enum(['sandbox', 'production']).default('sandbox'),
        keyId: z.string().trim().min(5).max(80).regex(/^[A-Za-z0-9_-]+$/, 'Copy the key exactly as the gateway shows it'),
        keySecret: z.string().trim().max(200).default(''),
        webhookSecret: z.string().trim().max(200).default(''),
      }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    if (b.provider === 'razorpay' && !/^rzp_(test|live)_[A-Za-z0-9]{6,40}$/.test(b.keyId)) {
      throw badRequest('A Razorpay key ID looks like rzp_live_…', { fields: { keyId: 'A Razorpay key ID looks like rzp_live_…' } });
    }
    // Razorpay's own key says whether it is a test key.
    const mode = b.provider === 'razorpay' ? (b.keyId.startsWith('rzp_live_') ? 'production' : 'sandbox') : b.mode;
    return withTenant(req, async (tx) => {
      const q = orm(tx);
      const [saved] = await q.select({ provider: schoolGateways.provider, keyId: schoolGateways.keyId, keySecret: schoolGateways.keySecret })
        .from(schoolGateways).where(eq(schoolGateways.schoolId, schoolId));
      const same = saved && saved.provider === b.provider && saved.keyId === b.keyId;
      // A new key id comes with its own secret.
      if (!b.keySecret && !same) throw badRequest('Enter the key secret.', { fields: { keySecret: 'Enter the key secret' } });
      const secret = b.keySecret ? encrypt(config, b.keySecret) : saved!.keySecret;
      const hook = b.webhookSecret ? encrypt(config, b.webhookSecret) : null;
      const account = { provider: b.provider, mode, keyId: b.keyId, keySecret: secret };
      await q.insert(schoolGateways).values({ schoolId, ...account, webhookSecret: hook }).onConflictDoUpdate({
        target: schoolGateways.schoolId,
        set: {
          ...account, updatedAt: sql`now()`,
          // A blank webhook secret keeps the saved one, but only for the same gateway.
          webhookSecret: sql`case when ${schoolGateways.provider} = excluded.provider then coalesce(excluded.webhook_secret, ${schoolGateways.webhookSecret}) else excluded.webhook_secret end`,
        },
      });
      // Saving keys means parents pay through that gateway.
      await q.insert(settings).values({ schoolId, key: 'payments.gateway', value: b.provider, updatedBy: authOf(req).userId })
        .onConflictDoUpdate({ target: [settings.schoolId, settings.key], set: { value: b.provider, updatedBy: authOf(req).userId, updatedAt: sql`now()` } });
      // A school that had chosen counter payments only now wants online payment too.
      await q.delete(settings).where(and(eq(settings.schoolId, schoolId), eq(settings.key, 'payments.online_enabled')));
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'payments.account_saved', entity: 'school', entityId: schoolId, meta: { provider: b.provider, mode, keyId: b.keyId } });
      return view(schoolId, (await current(tx))[0]);
    });
  });

  app.delete('/school/payment-account', { schema: { tags: gatewayTags, summary: 'Remove the keys; online fee payment stops' } }, async (req) => {
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      await orm(tx).delete(schoolGateways).where(eq(schoolGateways.schoolId, schoolId));
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'payments.account_removed', entity: 'school', entityId: schoolId });
      return view(schoolId);
    });
  });

  // ── The school's VidyaOS plan ───────────────────────────────────────────
  const tags = ['Plan and billing (school)'];
  const activeStudents = async (schoolId: string) => db.system(async (tx) => {
    return orm(tx).$count(students, and(eq(students.schoolId, schoolId), eq(students.status, 'active')));
  });

  app.get('/subscription', { schema: { tags, summary: 'Current plan, its state, prices to renew and past payments' } }, async (req) => {
    const schoolId = schoolOf(req);
    const rc = await runtimeConfig(db, config);
    const students = await activeStudents(schoolId);
    const data = await db.system(async (tx) => {
      const q = orm(tx);
      const [school] = await q.select({ plan: schools.plan, paidUntil: schools.paidUntil, planName: sql<string>`${plans.name}`, studentLimit: plans.studentLimit })
        .from(schools).innerJoin(plans, eq(plans.key, schools.plan)).where(eq(schools.id, schoolId));
      const gst = await gstPercent(tx);
      const offered = await q.select().from(plans).where(and(eq(plans.isPublic, true), gt(plans.pricePaise, 0))).orderBy(asc(plans.sort), asc(plans.name));
      return {
        school: school!, gst,
        choices: offered.map((p) => ({
          key: p.key, name: p.name, studentLimit: p.studentLimit, fits: !p.studentLimit || p.studentLimit >= students,
          yearly: quote(p, Math.max(1, students), 'yearly', gst), monthly: quote(p, Math.max(1, students), 'monthly', gst),
        })),
      };
    });
    const payments = await withTenant(req, (tx) => orm(tx).select({
      id: subscriptionPayments.id, planKey: subscriptionPayments.planKey, cycle: subscriptionPayments.cycle, students: subscriptionPayments.students,
      amountPaise: subscriptionPayments.amountPaise, gstPaise: subscriptionPayments.gstPaise, gateway: subscriptionPayments.gateway,
      gatewayPaymentId: sql<string | null>`coalesce(${subscriptionPayments.reference}, ${subscriptionPayments.gatewayPaymentId})`,
      periodFrom: subscriptionPayments.periodFrom, periodTo: subscriptionPayments.periodTo, paidAt: subscriptionPayments.paidAt,
    }).from(subscriptionPayments).where(eq(subscriptionPayments.status, 'paid')).orderBy(desc(subscriptionPayments.paidAt)).limit(50));
    const invoices = await withTenant(req, (tx) => orm(tx).select({
      id: platformInvoices.id, number: platformInvoices.number, issuedOn: platformInvoices.issuedOn,
      totalPaise: sql<number>`(${platformInvoices.data}->>'totalPaise')::int`,
    }).from(platformInvoices).orderBy(desc(platformInvoices.createdAt)).limit(100));
    const gateway = signupGateway(rc);
    return {
      plan: { key: data.school.plan, name: data.school.planName, studentLimit: data.school.studentLimit },
      students, gstPercent: data.gst, choices: data.choices, payments, invoices,
      ...subscriptionState(data.school.paidUntil, todayIn('Asia/Kolkata'), config.SUBSCRIPTION_GRACE_DAYS),
      canPayOnline: !!gateway, testPayments: gateway?.name === 'mock',
    };
  });

  app.get('/subscription/invoices/:id.pdf', { schema: { tags, summary: 'A tax invoice for a plan payment', params: z.object({ id: z.string().uuid() }) } }, async (req, reply) => {
    schoolOf(req);
    const [inv] = await withTenant(req, (tx) => orm(tx).select({ number: platformInvoices.number, issuedOn: platformInvoices.issuedOn, data: platformInvoices.data })
      .from(platformInvoices).where(eq(platformInvoices.id, req.params.id)));
    if (!inv) throw notFound('Invoice');
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `inline; filename="${String(inv.number).replace(/\//g, '-')}.pdf"`).send(await renderTaxInvoice(inv));
  });

  app.post('/subscription/order', {
    schema: { tags, summary: 'Start paying for a plan; the amount is worked out on the server', body: z.object({ plan: z.string().max(30), cycle: z.enum(['monthly', 'yearly']) }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const rc = await runtimeConfig(db, config);
    const gateway = signupGateway(rc);
    if (!gateway) throw new AppError(503, 'GATEWAY_NOT_CONFIGURED', 'Online payment is not available yet. Please contact us.');
    const students = Math.max(1, await activeStudents(schoolId));
    const { plan, price } = await db.system(async (tx) => {
      const [p] = await orm(tx).select().from(plans).where(and(eq(plans.key, req.body.plan), eq(plans.isPublic, true), gt(plans.pricePaise, 0)));
      if (!p) throw notFound('Plan');
      if (p.studentLimit && students > p.studentLimit) throw badRequest(`The ${p.name} plan is for up to ${p.studentLimit} students; your school has ${students}.`);
      return { plan: p, price: quote(p, students, req.body.cycle, await gstPercent(tx)) };
    });
    // The gateway is called outside any database transaction.
    const [payer] = await db.system((tx) => orm(tx).select({ name: users.name, phone: users.phone, email: users.email, schoolPhone: sql<string | null>`${schools.phone}` })
      .from(users).innerJoin(schools, eq(schools.id, users.schoolId)).where(eq(users.id, authOf(req).userId)));
    const order = await gateway.createOrder({
      amountPaise: price.amountPaise, receipt: `plan-${schoolId.slice(0, 8)}`, notes: { school: schoolId, plan: plan.key },
      customer: { id: schoolId, name: payer!.name, email: payer!.email, phone: payer!.phone ?? payer!.schoolPhone },
    });
    await withTenant(req, async (tx) => {
      await orm(tx).insert(subscriptionPayments).values({
        schoolId, planKey: plan.key, cycle: req.body.cycle, students, basePaise: price.basePaise, gstPaise: price.gstPaise, amountPaise: price.amountPaise,
        gateway: gateway.name, gatewayOrderId: order.id,
      });
    });
    return { gateway: gateway.name, keyId: gateway.keyId, gatewayOrderId: order.id, sessionId: order.sessionId, mode: gateway.mode, planName: plan.name, students, ...price };
  });

  app.post('/subscription/verify', {
    schema: { tags, summary: 'Report a completed plan payment', body: z.object({ gatewayOrderId: z.string().max(100), paymentId: z.string().max(100).optional(), signature: z.string().max(200).optional() }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const rc = await runtimeConfig(db, config);
    const [own] = await withTenant(req, (tx) => orm(tx).select({ gateway: subscriptionPayments.gateway, amountPaise: subscriptionPayments.amountPaise })
      .from(subscriptionPayments).where(eq(subscriptionPayments.gatewayOrderId, req.body.gatewayOrderId)));
    const gateway = signupGateway(rc);
    if (!own || !gateway || gateway.name !== own.gateway) throw notFound('Order');
    const paid = await gateway.confirm(req.body.gatewayOrderId, req.body);
    if (!paid || (paid.amountPaise !== undefined && paid.amountPaise !== own.amountPaise)) throw new AppError(400, 'BAD_SIGNATURE', 'The payment could not be verified.');
    const result = await db.system((tx) => applySubscriptionPayment(tx, req.body.gatewayOrderId, paid.paymentId));
    req.server.deps.cache.clear(schoolId);
    return result;
  });

  /** Local testing only: stands in for the payment window. */
  app.post('/subscription/test-pay', { schema: { tags, summary: 'Test payment (only when test payments are allowed)', body: z.object({ gatewayOrderId: z.string().max(100) }) } }, async (req) => {
    const rc = await runtimeConfig(db, config);
    if (signupGateway(rc)?.name !== 'mock') throw notFound('Route');
    const [own] = await withTenant(req, (tx) => orm(tx).select({ id: subscriptionPayments.id }).from(subscriptionPayments)
      .where(and(eq(subscriptionPayments.gatewayOrderId, req.body.gatewayOrderId), eq(subscriptionPayments.gateway, 'mock'))));
    if (!own) throw notFound('Order');
    return db.system((tx) => applySubscriptionPayment(tx, req.body.gatewayOrderId, `pay_test_${req.body.gatewayOrderId.slice(-12)}`));
  });
};

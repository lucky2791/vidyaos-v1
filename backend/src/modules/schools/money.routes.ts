import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { AppError, badRequest, notFound } from '../../core/errors.js';
import { subscriptionState } from '../../core/subscription.js';
import { audit, todayIn } from '../../core/util.js';
import { encrypt, runtimeConfig } from '../integrations/integrations.service.js';
import { gstPercent, quote, signupGateway, type Plan } from '../public/signup.service.js';
import { applySubscriptionPayment } from './subscription.service.js';
import { renderTaxInvoice } from './taxinvoice.js';

/** A school's own payment account for fees, and its VidyaOS plan. */
export const schoolMoneyRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requirePerm('settings.write'));

  // ── Online fee payments: the school's own Razorpay account ──────────────
  const gatewayTags = ['School payment account'];
  const view = (schoolId: string, row?: { keyId: string; webhookSecret: string | null }) => ({
    configured: !!row, keyId: row?.keyId ?? null, hasWebhookSecret: !!row?.webhookSecret,
    webhookUrl: `${config.PUBLIC_APP_URL}/api/payments/webhook/razorpay/${schoolId}`,
  });
  const current = (tx: Parameters<Parameters<typeof withTenant>[1]>[0]) =>
    tx<{ keyId: string; webhookSecret: string | null }[]>`select key_id, webhook_secret from school_gateways where school_id = app_school_id()`;

  app.get('/school/payment-account', { schema: { tags: gatewayTags, summary: 'Whether the school has its own Razorpay keys (secrets are never returned)' } },
    async (req) => { const id = schoolOf(req); return withTenant(req, async (tx) => view(id, (await current(tx))[0])); });

  app.put('/school/payment-account', {
    schema: {
      tags: gatewayTags, summary: 'Save the school\'s Razorpay keys; leave a secret empty to keep the saved one',
      body: z.object({
        keyId: z.string().trim().regex(/^rzp_(test|live)_[A-Za-z0-9]{6,40}$/, 'A Razorpay key ID looks like rzp_live_…'),
        keySecret: z.string().trim().max(200).default(''),
        webhookSecret: z.string().trim().max(200).default(''),
      }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    return withTenant(req, async (tx) => {
      const [saved] = await tx<{ keyId: string; keySecret: string }[]>`select key_id, key_secret from school_gateways where school_id = ${schoolId}`;
      // A new key id comes with its own secret.
      if (!b.keySecret && (!saved || saved.keyId !== b.keyId)) throw badRequest('Enter the key secret.', { fields: { keySecret: 'Enter the key secret' } });
      const secret = b.keySecret ? encrypt(config, b.keySecret) : saved!.keySecret;
      const hook = b.webhookSecret ? encrypt(config, b.webhookSecret) : null;
      await tx`insert into school_gateways (school_id, key_id, key_secret, webhook_secret) values (${schoolId}, ${b.keyId}, ${secret}, ${hook})
        on conflict (school_id) do update set key_id = excluded.key_id, key_secret = excluded.key_secret,
          webhook_secret = coalesce(excluded.webhook_secret, school_gateways.webhook_secret), updated_at = now()`;
      // Saving real keys means parents pay through Razorpay.
      await tx`insert into settings (school_id, key, value, updated_by) values (${schoolId}, 'payments.gateway', ${tx.json('razorpay')}, ${authOf(req).userId})
        on conflict (school_id, key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
      // A school that had chosen counter payments only now wants online payment too.
      await tx`delete from settings where school_id = ${schoolId} and key = 'payments.online_enabled'`;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'payments.account_saved', entity: 'school', entityId: schoolId, meta: { keyId: b.keyId } });
      return view(schoolId, (await current(tx))[0]);
    });
  });

  app.delete('/school/payment-account', { schema: { tags: gatewayTags, summary: 'Remove the keys; online fee payment stops' } }, async (req) => {
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      await tx`delete from school_gateways where school_id = ${schoolId}`;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'payments.account_removed', entity: 'school', entityId: schoolId });
      return view(schoolId);
    });
  });

  // ── The school's VidyaOS plan ───────────────────────────────────────────
  const tags = ['Plan and billing (school)'];
  const activeStudents = async (schoolId: string) => db.system(async (tx) => {
    const [r] = await tx<{ n: number }[]>`select count(*)::int as n from students where school_id = ${schoolId} and status = 'active'`;
    return r!.n;
  });

  app.get('/subscription', { schema: { tags, summary: 'Current plan, its state, prices to renew and past payments' } }, async (req) => {
    const schoolId = schoolOf(req);
    const rc = await runtimeConfig(db, config);
    const students = await activeStudents(schoolId);
    const data = await db.system(async (tx) => {
      const [school] = await tx<{ plan: string; paidUntil: string | null; planName: string; studentLimit: number | null }[]>`
        select s.plan, s.paid_until, p.name as plan_name, p.student_limit from schools s join plans p on p.key = s.plan where s.id = ${schoolId}`;
      const gst = await gstPercent(tx);
      const plans = await tx<Plan[]>`select * from plans where is_public and price_paise > 0 order by sort, name`;
      return {
        school: school!, gst,
        choices: plans.map((p) => ({
          key: p.key, name: p.name, studentLimit: p.studentLimit, fits: !p.studentLimit || p.studentLimit >= students,
          yearly: quote(p, Math.max(1, students), 'yearly', gst), monthly: quote(p, Math.max(1, students), 'monthly', gst),
        })),
      };
    });
    const payments = await withTenant(req, (tx) => tx`
      select id, plan_key, cycle, students, amount_paise, gst_paise, gateway, gateway_payment_id, period_from, period_to, paid_at
      from subscription_payments where status = 'paid' order by paid_at desc limit 50`);
    const invoices = await withTenant(req, (tx) => tx`select id, number, issued_on, (data->>'totalPaise')::int as total_paise from platform_invoices order by created_at desc limit 100`);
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
    const [inv] = await withTenant(req, (tx) => tx<any[]>`select number, issued_on, data from platform_invoices where id = ${req.params.id}`);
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
      const [p] = await tx<Plan[]>`select * from plans where key = ${req.body.plan} and is_public and price_paise > 0`;
      if (!p) throw notFound('Plan');
      if (p.studentLimit && students > p.studentLimit) throw badRequest(`The ${p.name} plan is for up to ${p.studentLimit} students; your school has ${students}.`);
      return { plan: p, price: quote(p, students, req.body.cycle, await gstPercent(tx)) };
    });
    // The gateway is called outside any database transaction.
    const order = await gateway.createOrder({ amountPaise: price.amountPaise, receipt: `plan-${schoolId.slice(0, 8)}`, notes: { school: schoolId, plan: plan.key } });
    await withTenant(req, async (tx) => {
      await tx`insert into subscription_payments (school_id, plan_key, cycle, students, base_paise, gst_paise, amount_paise, gateway, gateway_order_id)
        values (${schoolId}, ${plan.key}, ${req.body.cycle}, ${students}, ${price.basePaise}, ${price.gstPaise}, ${price.amountPaise}, ${gateway.name}, ${order.id})`;
    });
    return { gateway: gateway.name, keyId: gateway.keyId, gatewayOrderId: order.id, planName: plan.name, students, ...price };
  });

  app.post('/subscription/verify', {
    schema: { tags, summary: 'Report a completed plan payment', body: z.object({ gatewayOrderId: z.string().max(100), paymentId: z.string().max(100), signature: z.string().max(200) }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const rc = await runtimeConfig(db, config);
    const [own] = await withTenant(req, (tx) => tx<{ gateway: string }[]>`select gateway from subscription_payments where gateway_order_id = ${req.body.gatewayOrderId}`);
    const gateway = signupGateway(rc);
    if (!own || !gateway || gateway.name !== own.gateway) throw notFound('Order');
    if (!gateway.verifySignature(req.body.gatewayOrderId, req.body.paymentId, req.body.signature)) throw new AppError(400, 'BAD_SIGNATURE', 'The payment could not be verified.');
    const result = await db.system((tx) => applySubscriptionPayment(tx, req.body.gatewayOrderId, req.body.paymentId));
    req.server.deps.cache.clear(schoolId);
    return result;
  });

  /** Local testing only: stands in for the payment window. */
  app.post('/subscription/test-pay', { schema: { tags, summary: 'Test payment (only when test payments are allowed)', body: z.object({ gatewayOrderId: z.string().max(100) }) } }, async (req) => {
    const rc = await runtimeConfig(db, config);
    if (signupGateway(rc)?.name !== 'mock') throw notFound('Route');
    const [own] = await withTenant(req, (tx) => tx`select 1 from subscription_payments where gateway_order_id = ${req.body.gatewayOrderId} and gateway = 'mock'`);
    if (!own) throw notFound('Order');
    return db.system((tx) => applySubscriptionPayment(tx, req.body.gatewayOrderId, `pay_test_${req.body.gatewayOrderId.slice(-12)}`));
  });
};

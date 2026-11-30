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

  // ── Online fee payments: the school's own Razorpay or Cashfree account ──
  const gatewayTags = ['School payment account'];
  type Saved = { provider: 'razorpay' | 'cashfree'; mode: string; keyId: string; webhookSecret: string | null };
  const view = (schoolId: string, row?: Saved) => ({
    configured: !!row, provider: row?.provider ?? 'razorpay', mode: row?.mode ?? 'sandbox', keyId: row?.keyId ?? null, hasWebhookSecret: !!row?.webhookSecret,
    webhookUrls: Object.fromEntries(['razorpay', 'cashfree'].map((p) => [p, `${config.PUBLIC_APP_URL}/api/payments/webhook/${p}/${schoolId}`])),
  });
  const current = (tx: Parameters<Parameters<typeof withTenant>[1]>[0]) =>
    tx<Saved[]>`select provider, mode, key_id, webhook_secret from school_gateways where school_id = app_school_id()`;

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
      const [saved] = await tx<{ provider: string; keyId: string; keySecret: string }[]>`select provider, key_id, key_secret from school_gateways where school_id = ${schoolId}`;
      const same = saved && saved.provider === b.provider && saved.keyId === b.keyId;
      // A new key id comes with its own secret.
      if (!b.keySecret && !same) throw badRequest('Enter the key secret.', { fields: { keySecret: 'Enter the key secret' } });
      const secret = b.keySecret ? encrypt(config, b.keySecret) : saved!.keySecret;
      const hook = b.webhookSecret ? encrypt(config, b.webhookSecret) : null;
      await tx`insert into school_gateways (school_id, provider, mode, key_id, key_secret, webhook_secret) values (${schoolId}, ${b.provider}, ${mode}, ${b.keyId}, ${secret}, ${hook})
        on conflict (school_id) do update set provider = excluded.provider, mode = excluded.mode, key_id = excluded.key_id, key_secret = excluded.key_secret,
          webhook_secret = case when school_gateways.provider = excluded.provider then coalesce(excluded.webhook_secret, school_gateways.webhook_secret) else excluded.webhook_secret end, updated_at = now()`;
      // Saving keys means parents pay through that gateway.
      await tx`insert into settings (school_id, key, value, updated_by) values (${schoolId}, 'payments.gateway', ${tx.json(b.provider)}, ${authOf(req).userId})
        on conflict (school_id, key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
      // A school that had chosen counter payments only now wants online payment too.
      await tx`delete from settings where school_id = ${schoolId} and key = 'payments.online_enabled'`;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'payments.account_saved', entity: 'school', entityId: schoolId, meta: { provider: b.provider, mode, keyId: b.keyId } });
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
      select id, plan_key, cycle, students, amount_paise, gst_paise, gateway, coalesce(reference, gateway_payment_id) as gateway_payment_id, period_from, period_to, paid_at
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
    const [payer] = await db.system((tx) => tx<{ name: string; phone: string | null; email: string | null; schoolPhone: string | null }[]>`
      select u.name, u.phone, u.email, s.phone as school_phone from users u join schools s on s.id = u.school_id where u.id = ${authOf(req).userId}`);
    const order = await gateway.createOrder({
      amountPaise: price.amountPaise, receipt: `plan-${schoolId.slice(0, 8)}`, notes: { school: schoolId, plan: plan.key },
      customer: { id: schoolId, name: payer!.name, email: payer!.email, phone: payer!.phone ?? payer!.schoolPhone },
    });
    await withTenant(req, async (tx) => {
      await tx`insert into subscription_payments (school_id, plan_key, cycle, students, base_paise, gst_paise, amount_paise, gateway, gateway_order_id)
        values (${schoolId}, ${plan.key}, ${req.body.cycle}, ${students}, ${price.basePaise}, ${price.gstPaise}, ${price.amountPaise}, ${gateway.name}, ${order.id})`;
    });
    return { gateway: gateway.name, keyId: gateway.keyId, gatewayOrderId: order.id, sessionId: order.sessionId, mode: gateway.mode, planName: plan.name, students, ...price };
  });

  app.post('/subscription/verify', {
    schema: { tags, summary: 'Report a completed plan payment', body: z.object({ gatewayOrderId: z.string().max(100), paymentId: z.string().max(100).optional(), signature: z.string().max(200).optional() }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const rc = await runtimeConfig(db, config);
    const [own] = await withTenant(req, (tx) => tx<{ gateway: string; amountPaise: number }[]>`select gateway, amount_paise from subscription_payments where gateway_order_id = ${req.body.gatewayOrderId}`);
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
    const [own] = await withTenant(req, (tx) => tx`select 1 from subscription_payments where gateway_order_id = ${req.body.gatewayOrderId} and gateway = 'mock'`);
    if (!own) throw notFound('Order');
    return db.system((tx) => applySubscriptionPayment(tx, req.body.gatewayOrderId, `pay_test_${req.body.gatewayOrderId.slice(-12)}`));
  });
};

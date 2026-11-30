import type { FastifyPluginAsync } from 'fastify';
import type { FastifyPluginAsyncZod, ZodTypeProvider } from 'fastify-type-provider-zod';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { authOf, schoolOf, withTenant } from '../../core/context.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { balanceOf } from './fees.domain.js';
import { assertInvoiceAccess, getInvoice, recordPayment } from './fees.service.js';
import { hmac, methodOf, mockGateway, safeEqual, testPaymentsAllowed, type PayMethod } from './gateways.js';
import { schoolGateway, schoolKeys } from './schoolgateway.js';
import { noteUnmatched } from './unmatched.js';
import { applySubscriptionPayment } from '../schools/subscription.service.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { provisionOrder } from '../public/signup.service.js';
import { and, eq } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { paymentOrders, schools, signupOrders, subscriptionPayments, users } from '../../db/schema.js';

/**
 * Online fee payment:
 *   1. POST /payments/orders        → creates a gateway order for an invoice
 *   2. the app opens the checkout   → Razorpay Checkout, or the built-in test checkout (mock)
 *   3. POST /payments/verify        → checks the gateway signature and records the payment + receipt
 *   A school's Razorpay account also calls POST /payments/webhook/razorpay/<school id>, so a payment is
 *   recorded even if the app closes.
 */
export const paymentsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  const tags = ['Payments (online)'];

  app.register(async (scope) => {
    const authed = scope.withTypeProvider<ZodTypeProvider>();
    authed.addHook('onRequest', app.authenticate);

    authed.post('/payments/orders', {
      schema: {
        tags, summary: 'Create a checkout order for an invoice (parent of the student, or fees.collect)',
        body: z.object({ invoiceId: z.string().uuid(), amountPaise: z.number().int().min(100).optional() }),
      },
    }, async (req) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      if (!a.isParent && !a.permissions.has('fees.collect')) throw forbidden();
      return withTenant(req, async (tx) => {
        await assertInvoiceAccess(tx, a, req.body.invoiceId);
        const s = await getSettings(tx, schoolId, ['payments.online_enabled', 'payments.gateway', 'fees.allow_partial_payment']);
        if (!s['payments.online_enabled']) throw new AppError(403, 'ONLINE_PAYMENTS_OFF', 'Online payment is turned off by the school. Please pay at the fee counter.');
        const inv = await getInvoice(tx, req.body.invoiceId);
        if (inv.status === 'cancelled') throw conflict('This invoice is cancelled.');
        const balance = balanceOf(inv);
        if (!balance) throw conflict('This invoice is already paid.');
        const amount = req.body.amountPaise ?? balance;
        if (amount > balance) throw badRequest('Amount is more than the balance.');
        if (amount < balance && !s['fees.allow_partial_payment']) throw badRequest('Part payment is not allowed. Please pay the full balance.');

        const gateway = await schoolGateway(tx, config, schoolId, s['payments.gateway']);
        const q = orm(tx);
        const [school] = await q.select({ name: schools.name, phone: schools.phone }).from(schools).where(eq(schools.id, schoolId));
        const [payer] = await q.select({ name: users.name, phone: users.phone, email: users.email }).from(users).where(eq(users.id, a.userId));
        const order = await gateway.createOrder({
          amountPaise: amount, receipt: inv.number, notes: { invoiceId: inv.id, schoolId },
          customer: { id: a.userId, name: payer!.name, email: payer!.email, phone: payer!.phone ?? school!.phone },
        });
        await q.insert(paymentOrders).values({ schoolId, invoiceId: inv.id, amountPaise: amount, gateway: gateway.name, gatewayOrderId: order.id, createdBy: a.userId });
        return {
          orderId: order.id, gateway: gateway.name, keyId: gateway.keyId, sessionId: order.sessionId, mode: gateway.mode, amountPaise: amount, currency: 'INR',
          invoice: { id: inv.id, number: inv.number, period: inv.periodLabel },
          student: `${inv.firstName} ${inv.lastName}`.trim(), schoolName: school!.name,
        };
      });
    });

    // Test checkout only: simulates what Razorpay Checkout returns to the app.
    authed.post('/payments/mock/:orderId/complete', {
      schema: {
        tags, summary: 'Test gateway: complete or fail a checkout (demo only)',
        params: z.object({ orderId: z.string() }),
        body: z.object({ method: z.enum(['upi', 'card', 'netbanking']), outcome: z.enum(['success', 'failure']).default('success') }),
      },
    }, async (req) => {
      if (!testPaymentsAllowed(config)) throw notFound('Route');
      const result = await withTenant(req, async (tx) => {
        const q = orm(tx);
        const [order] = await q.select().from(paymentOrders).where(eq(paymentOrders.gatewayOrderId, req.params.orderId));
        if (!order || order.gateway !== 'mock') throw notFound('Order');
        if (req.body.outcome === 'failure') {
          await q.update(paymentOrders).set({ status: 'failed' }).where(eq(paymentOrders.id, order.id));
          return null; // committed, then reported below
        }
        const paymentId = `pay_mock_${req.body.method}_${randomBytes(8).toString('hex')}`;
        return { orderId: order.gatewayOrderId, paymentId, signature: mockGateway(config.MOCK_GATEWAY_SECRET).sign(order.gatewayOrderId, paymentId) };
      });
      if (!result) throw new AppError(402, 'PAYMENT_FAILED', 'The payment was declined by the bank (test). No money was taken.');
      return result;
    });

    authed.post('/payments/verify', {
      schema: {
        tags, summary: 'Check a payment with the gateway and record it (safe to repeat)',
        body: z.object({ orderId: z.string(), paymentId: z.string().optional(), signature: z.string().optional() }),
      },
    }, async (req) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      const { order, gateway } = await withTenant(req, async (tx) => {
        const [order] = await orm(tx).select().from(paymentOrders).where(eq(paymentOrders.gatewayOrderId, req.body.orderId));
        if (!order) throw notFound('Order');
        await assertInvoiceAccess(tx, a, order.invoiceId);
        // Also refuses an order left over from testing.
        return { order, gateway: await schoolGateway(tx, config, schoolId, order.gateway) };
      });
      // The gateway is asked outside any database transaction.
      const paid = await gateway.confirm(req.body.orderId, req.body);
      if (!paid || (paid.amountPaise !== undefined && paid.amountPaise !== order.amountPaise)) {
        throw new AppError(400, 'BAD_SIGNATURE', 'Payment could not be verified. If money was deducted it will be recorded automatically or refunded by the bank.');
      }
      const method: PayMethod = paid.method ?? (/_card_/.test(paid.paymentId) ? 'card' : /_netbanking_/.test(paid.paymentId) ? 'netbanking' : 'upi');
      return withTenant(req, async (tx) => {
        const q = orm(tx);
        await q.select({ id: paymentOrders.id }).from(paymentOrders).where(eq(paymentOrders.id, order.id)).for('update');
        const r = await recordPayment(tx, schoolId, {
          invoiceId: order.invoiceId, amountPaise: order.amountPaise, method, gateway: order.gateway, gatewayPaymentId: paid.paymentId,
        });
        await q.update(paymentOrders).set({ status: 'paid' }).where(eq(paymentOrders.id, order.id));
        if (!r.duplicate) await audit(tx, req, { schoolId, userId: a.userId, action: 'payment.online', entity: 'payment', entityId: r.paymentId, meta: { amountPaise: order.amountPaise, gateway: order.gateway } });
        return { ...r, invoice: await getInvoice(tx, order.invoiceId) };
      });
    });
  });

  // Webhooks need the raw body for the signature, so they live in their own scope.
  const webhook: FastifyPluginAsync = async (scope) => {
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    const refuse = { error: { code: 'BAD_SIGNATURE', message: 'Invalid webhook signature.' } };
    type Paid = { orderId: string; paymentId: string; amountPaise: number; method: PayMethod };
    type Req = { body: unknown; headers: Record<string, unknown> };

    /** Razorpay signs the body; Cashfree signs the timestamp followed by the body. */
    const signedBy = {
      razorpay: (req: Req, secret: string | null | undefined) => !!secret && safeEqual(hmac(secret, req.body as string), String(req.headers['x-razorpay-signature'] ?? '')),
      cashfree: (req: Req, secret: string | null | undefined) => !!secret && safeEqual(hmac(secret, `${req.headers['x-webhook-timestamp']}${req.body}`, 'base64'), String(req.headers['x-webhook-signature'] ?? '')),
    };
    /** The successful payment in an event, or null for other events. */
    const read = {
      razorpay: (raw: string): Paid | null => {
        const event = JSON.parse(raw);
        const p = event?.payload?.payment?.entity;
        if (event.event !== 'payment.captured' || !p?.order_id) return null;
        return { orderId: p.order_id, paymentId: p.id, amountPaise: Number(p.amount), method: ['card', 'netbanking', 'upi'].includes(p.method) ? p.method : 'upi' };
      },
      cashfree: (raw: string): Paid | null => {
        const event = JSON.parse(raw);
        const { order, payment } = event?.data ?? {};
        if (event.type !== 'PAYMENT_SUCCESS_WEBHOOK' || payment?.payment_status !== 'SUCCESS' || !order?.order_id) return null;
        return { orderId: order.order_id, paymentId: `cf_${payment.cf_payment_id}`, amountPaise: Math.round(Number(payment.payment_amount) * 100), method: methodOf(payment.payment_group) };
      },
    };

    for (const provider of ['razorpay', 'cashfree'] as const) {
      // The platform's own account: plans bought on the website or renewed by a school.
      scope.post(`/payments/webhook/${provider}`, { schema: { tags, summary: `${provider} webhook for VidyaOS plan payments`, security: [] } }, async (req, reply) => {
        const rc = await runtimeConfig(db, config);
        const secret = provider === 'razorpay' ? rc.RAZORPAY_WEBHOOK_SECRET : rc.keys['cashfree.secret_key'];
        if (!signedBy[provider](req, secret)) return reply.status(400).send(refuse);
        const p = read[provider](req.body as string);
        if (!p) return { ok: true, ignored: true };
        await db.system(async (tx) => {
          const q = orm(tx);
          const [signup] = await q.select({ id: signupOrders.id, amountPaise: signupOrders.amountPaise }).from(signupOrders).where(eq(signupOrders.gatewayOrderId, p.orderId));
          if (signup) { if (p.amountPaise === signup.amountPaise) await provisionOrder(tx, signup.id, p.paymentId); return; }
          const [renewal] = await q.select({ amountPaise: subscriptionPayments.amountPaise }).from(subscriptionPayments).where(eq(subscriptionPayments.gatewayOrderId, p.orderId));
          if (renewal && p.amountPaise === renewal.amountPaise) await applySubscriptionPayment(tx, p.orderId, p.paymentId);
        });
        return { ok: true };
      });

      // A school's own account: its fee payments, signed with that school's secret.
      scope.post(`/payments/webhook/${provider}/:schoolId`, { schema: { tags, summary: `${provider} webhook for a school's fee payments`, security: [], params: z.object({ schoolId: z.string().uuid() }) } }, async (req, reply) => {
        const { schoolId } = req.params as { schoolId: string };
        const keys = await db.tenant({ schoolId, userId: null }, (tx) => schoolKeys(tx, config, schoolId));
        // Cashfree signs with the secret key; Razorpay with its own webhook secret.
        const secret = keys?.provider !== provider ? null : provider === 'razorpay' ? keys.webhookSecret : keys.keySecret;
        if (!signedBy[provider](req, secret)) return reply.status(400).send(refuse);
        const p = read[provider](req.body as string);
        if (!p) return { ok: true, ignored: true };
        await db.tenant({ schoolId, userId: null }, async (tx) => {
          const q = orm(tx);
          const [order] = await q.select().from(paymentOrders).where(and(eq(paymentOrders.gatewayOrderId, p.orderId), eq(paymentOrders.gateway, provider))).for('update');
          if (!order) return;
          if (await noteUnmatched(tx, config, schoolId, { invoiceId: order.invoiceId, amountPaise: p.amountPaise, gatewayPaymentId: p.paymentId })) return;
          await recordPayment(tx, schoolId, { invoiceId: order.invoiceId, amountPaise: p.amountPaise, method: p.method, gateway: provider, gatewayPaymentId: p.paymentId });
          await q.update(paymentOrders).set({ status: 'paid' }).where(eq(paymentOrders.id, order.id));
        });
        return { ok: true };
      });
    }
  };
  await app.register(webhook);
};

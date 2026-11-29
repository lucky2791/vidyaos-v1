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
import { gatewayFor, gatewayUsable, hmac, mockGateway, notSetUp, safeEqual, testPaymentsAllowed } from './gateways.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { provisionOrder } from '../public/signup.service.js';

/**
 * Online fee payment:
 *   1. POST /payments/orders        → creates a gateway order for an invoice
 *   2. the app opens the checkout   → Razorpay Checkout, or the built-in test checkout (mock)
 *   3. POST /payments/verify        → checks the gateway signature and records the payment + receipt
 *   Razorpay also calls POST /payments/webhook/razorpay, so a payment is recorded even if the app closes.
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
      const rc = await runtimeConfig(db, config);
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

        if (!gatewayUsable(s['payments.gateway'], rc)) throw notSetUp();
        const gateway = gatewayFor(s['payments.gateway'] as 'mock' | 'razorpay', rc);
        const order = await gateway.createOrder({ amountPaise: amount, receipt: inv.number, notes: { invoiceId: inv.id, schoolId } });
        await tx`insert into payment_orders (school_id, invoice_id, amount_paise, gateway, gateway_order_id, created_by)
                 values (${schoolId}, ${inv.id}, ${amount}, ${gateway.name}, ${order.id}, ${a.userId})`;
        const [school] = await tx`select name from schools where id = ${schoolId}`;
        return {
          orderId: order.id, gateway: gateway.name, keyId: gateway.keyId, amountPaise: amount, currency: 'INR',
          invoice: { id: inv.id, number: inv.number, period: inv.periodLabel },
          student: `${inv.firstName} ${inv.lastName}`.trim(), schoolName: school.name,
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
        const [order] = await tx`select * from payment_orders where gateway_order_id = ${req.params.orderId}`;
        if (!order || order.gateway !== 'mock') throw notFound('Order');
        if (req.body.outcome === 'failure') {
          await tx`update payment_orders set status = 'failed' where id = ${order.id}`;
          return null; // committed, then reported below
        }
        const paymentId = `pay_mock_${req.body.method}_${randomBytes(8).toString('hex')}`;
        return { orderId: order.gatewayOrderId as string, paymentId, signature: mockGateway(config.MOCK_GATEWAY_SECRET).sign(order.gatewayOrderId, paymentId) };
      });
      if (!result) throw new AppError(402, 'PAYMENT_FAILED', 'The payment was declined by the bank (test). No money was taken.');
      return result;
    });

    authed.post('/payments/verify', {
      schema: {
        tags, summary: 'Verify the checkout signature and record the payment (idempotent)',
        body: z.object({ orderId: z.string(), paymentId: z.string(), signature: z.string() }),
      },
    }, async (req) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      const rc = await runtimeConfig(db, config);
      return withTenant(req, async (tx) => {
        const [order] = await tx<any[]>`select * from payment_orders where gateway_order_id = ${req.body.orderId} for update`;
        if (!order) throw notFound('Order');
        await assertInvoiceAccess(tx, a, order.invoiceId);
        // An order left over from testing must not become a receipt.
        if (!gatewayUsable(order.gateway, rc)) throw notSetUp();
        const gateway = gatewayFor(order.gateway, rc);
        if (!gateway.verifySignature(req.body.orderId, req.body.paymentId, req.body.signature)) {
          throw new AppError(400, 'BAD_SIGNATURE', 'Payment could not be verified. If money was deducted it will be recorded automatically or refunded by the bank.');
        }
        const method = /_card_/.test(req.body.paymentId) ? 'card' : /_netbanking_/.test(req.body.paymentId) ? 'netbanking' : 'upi';
        const r = await recordPayment(tx, schoolId, {
          invoiceId: order.invoiceId, amountPaise: order.amountPaise, method, gateway: order.gateway, gatewayPaymentId: req.body.paymentId,
        });
        await tx`update payment_orders set status = 'paid' where id = ${order.id}`;
        if (!r.duplicate) await audit(tx, req, { schoolId, userId: a.userId, action: 'payment.online', entity: 'payment', entityId: r.paymentId, meta: { amountPaise: order.amountPaise, gateway: order.gateway } });
        return { ...r, invoice: await getInvoice(tx, order.invoiceId) };
      });
    });
  });

  // Razorpay webhook: needs the raw body for the signature, so it lives in its own scope.
  const webhook: FastifyPluginAsync = async (scope) => {
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    scope.post('/payments/webhook/razorpay', { schema: { tags, summary: 'Razorpay webhook (payment.captured)', security: [] } }, async (req, reply) => {
      const raw = req.body as string;
      const sig = String(req.headers['x-razorpay-signature'] ?? '');
      const { RAZORPAY_WEBHOOK_SECRET: secret } = await runtimeConfig(db, config);
      if (!secret || !safeEqual(hmac(secret, raw), sig)) {
        return reply.status(400).send({ error: { code: 'BAD_SIGNATURE', message: 'Invalid webhook signature.' } });
      }
      const event = JSON.parse(raw);
      const p = event?.payload?.payment?.entity;
      if (event.event !== 'payment.captured' || !p?.order_id) return { ok: true, ignored: true };
      await db.system(async (tx) => {
        const [order] = await tx<any[]>`select * from payment_orders where gateway_order_id = ${p.order_id} for update`;
        if (!order) {
          // A plan bought on the website: create the school if the amount matches.
          const [signup] = await tx<{ id: string; amountPaise: number }[]>`select id, amount_paise from signup_orders where gateway_order_id = ${p.order_id}`;
          if (signup && Number(p.amount) === signup.amountPaise) await provisionOrder(tx, signup.id, p.id);
          return;
        }
        const method = ['card', 'netbanking', 'upi'].includes(p.method) ? p.method : 'upi';
        await recordPayment(tx, order.schoolId, { invoiceId: order.invoiceId, amountPaise: p.amount, method, gateway: 'razorpay', gatewayPaymentId: p.id });
        await tx`update payment_orders set status = 'paid' where id = ${order.id}`;
      });
      return { ok: true };
    });
  };
  await app.register(webhook);
};

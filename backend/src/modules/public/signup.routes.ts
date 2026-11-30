import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError, badRequest, notFound } from '../../core/errors.js';
import { hashPassword, normalizePhone } from '../auth/auth.service.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { gstPercent, provisionOrder, quote, signupGateway, } from './signup.service.js';
import { FEE_COLLECTION } from '../schools/schools.service.js';
import { schoolByHost } from '../schools/subdomain.js';
import { and, asc, eq, gt, or, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { plans, schools, signupOrders } from '../../db/schema.js';
import { newPassword } from '../../core/util.js';

/**
 * Used by the public website: no sign-in. Amounts come from the plans on the
 * server, requests are rate limited, and a school is created only after the
 * payment signature is verified (or for a plan the platform marked free to start).
 */
const id = z.object({ id: z.string().uuid() });
const line = (max: number) => z.string().trim().max(max);

const signupBody = z.object({
  plan: line(30).min(2),
  cycle: z.enum(['monthly', 'yearly']).default('yearly'),
  students: z.number().int().min(1).max(20_000),
  school: z.object({ name: line(120).min(3), board: line(40).min(2), city: line(80).min(2), state: line(80).min(2), address: line(300).default(''), phone: line(20).default(''), feeCollection: z.enum(FEE_COLLECTION).default('later') }),
  admin: z.object({
    name: line(80).min(2), email: z.string().trim().email().max(120),
    phone: z.string().trim().regex(/^(\+?91[ -]?)?[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number'),
    password: newPassword(10, 'Use at least 10 characters'),
  }),
  acceptTerms: z.literal(true, { message: 'Please accept the terms' }),
  /** Hidden field: people leave it empty, bots fill it. */
  website: z.string().max(0).optional(),
  utm: z.record(z.string().max(40), line(200)).default({}),
});

export const signupRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  const tags = ['Public (website)'];
  const open = { security: [] as never[] };
  // Tests run many purchases from one address.
  const perWindow = (max: number) => ({ max: config.NODE_ENV === 'test' ? 10_000 : max, timeWindow: '10 minutes' });

  const publicPlans = () => db.system(async (tx) => {
    const list = await orm(tx).select({
      key: plans.key, name: plans.name, tagline: plans.tagline, features: plans.features, pricePaise: plans.pricePaise, minYearlyPaise: plans.minYearlyPaise,
      studentLimit: plans.studentLimit, trialDays: plans.trialDays, selfServe: plans.selfServe, popular: plans.popular, sort: plans.sort,
    }).from(plans).where(eq(plans.isPublic, true)).orderBy(asc(plans.sort), asc(plans.name));
    return { plans: list, gstPercent: await gstPercent(tx) };
  });

  app.get('/public/school-brand', { schema: { tags, ...open, summary: 'Name, logo and colour of the school whose address was opened, or null' } }, async (req) => {
    const school = await schoolByHost(db, config, req.headers.host);
    return { school: school ? { name: school.name, subdomain: school.subdomain, color: school.brandColor, logo: school.logo } : null };
  });

  // Asked by the web server before it gets a certificate for an address (Caddy on-demand TLS).
  app.get('/public/domain-allowed', { schema: { tags, ...open, summary: 'Is this a school address of this platform', querystring: z.object({ domain: z.string().max(253) }) } }, async (req) => {
    if (!(await schoolByHost(db, config, req.query.domain))) throw notFound('Domain');
    return { ok: true };
  });

  app.get('/public/plans', { schema: { tags, ...open, summary: 'Plans shown on the website' } }, async (_req, reply) => {
    const rc = await runtimeConfig(db, config);
    const gateway = signupGateway(rc);
    reply.header('Cache-Control', 'public, max-age=60');
    return { currency: 'INR', ...(await publicPlans()), onlinePurchase: !!gateway, testPayments: gateway?.name === 'mock' };
  });

  app.post('/public/signup', {
    config: { rateLimit: perWindow(5) },
    schema: { tags, ...open, summary: 'Start buying a plan (or a free trial the platform allows)', body: signupBody },
  }, async (req, reply) => {
    const b = req.body;
    const rc = await runtimeConfig(db, config);
    const passwordHash = await hashPassword(b.admin.password);
    const phone = normalizePhone(b.admin.phone);

    const prepared = await db.system(async (tx) => {
      const q = orm(tx);
      const [plan] = await q.select().from(plans).where(and(eq(plans.key, b.plan), eq(plans.isPublic, true)));
      if (!plan) throw notFound('Plan');
      if (plan.studentLimit && b.students > plan.studentLimit) throw badRequest(`The ${plan.name} plan is for up to ${plan.studentLimit} students.`);
      const free = plan.pricePaise === 0;
      // A free start has to be switched on by the platform admin; otherwise sales handles it.
      if (free && !(plan.selfServe && plan.trialDays > 0)) throw badRequest('This plan cannot be started online yet. Please book a demo.');
      const price = free ? { basePaise: 0, gstPaise: 0, amountPaise: 0 } : quote(plan, b.students, b.cycle, await gstPercent(tx));
      if (!free && !signupGateway(rc)) throw new AppError(503, 'GATEWAY_NOT_CONFIGURED', 'Online purchase is not available yet. Please book a demo.');
      const recent = await q.$count(signupOrders, and(
        or(sql`lower(${signupOrders.adminEmail}) = ${b.admin.email.toLowerCase()}`, eq(signupOrders.adminPhone, phone)),
        gt(signupOrders.createdAt, sql`now() - interval '1 day'`),
        eq(signupOrders.status, 'provisioned'),
      ));
      if (recent >= 2) throw new AppError(429, 'TOO_MANY', 'This email or mobile has just created schools. Please contact us.');
      const [order] = await q.insert(signupOrders).values({
        planKey: plan.key, cycle: free ? 'trial' : b.cycle, students: b.students, school: b.school, adminName: b.admin.name,
        adminEmail: b.admin.email.toLowerCase(), adminPhone: phone, passwordHash, basePaise: price.basePaise, gstPaise: price.gstPaise,
        amountPaise: price.amountPaise, utm: b.utm, ip: req.ip,
      }).returning({ id: signupOrders.id });
      if (free) return { orderId: order!.id, free: true as const, ...(await provisionOrder(tx, order!.id, null)) };
      return { orderId: order!.id, free: false as const, planName: plan.name, ...price };
    });

    reply.status(201);
    if (prepared.free) return { status: 'ready', orderId: prepared.orderId, schoolName: prepared.schoolName, schoolCode: prepared.schoolCode, adminEmail: prepared.adminEmail, appUrl: config.PUBLIC_APP_URL };

    // The gateway is called outside the database transaction.
    const gateway = signupGateway(rc)!;
    const gatewayOrder = await gateway.createOrder({
      amountPaise: prepared.amountPaise, receipt: prepared.orderId, notes: { signupOrder: prepared.orderId, plan: b.plan },
      customer: { id: prepared.orderId, name: b.admin.name, email: b.admin.email, phone },
    });
    await db.system((tx) => orm(tx).update(signupOrders).set({ gateway: gateway.name, gatewayOrderId: gatewayOrder.id }).where(eq(signupOrders.id, prepared.orderId)));
    return {
      status: 'payment_required', orderId: prepared.orderId, gateway: gateway.name, keyId: gateway.keyId, gatewayOrderId: gatewayOrder.id, sessionId: gatewayOrder.sessionId, mode: gateway.mode,
      basePaise: prepared.basePaise, gstPaise: prepared.gstPaise, amountPaise: prepared.amountPaise, planName: prepared.planName,
    };
  });

  app.post('/public/signup/:id/pay', {
    config: { rateLimit: perWindow(20) },
    schema: { tags, ...open, summary: 'Report a completed payment; the school is created when the signature checks out', params: id, body: z.object({ paymentId: line(100).min(5).optional(), signature: line(200).min(10).optional() }) },
  }, async (req) => {
    const rc = await runtimeConfig(db, config);
    const [order] = await db.system((tx) => orm(tx)
      .select({ gatewayOrderId: signupOrders.gatewayOrderId, gateway: signupOrders.gateway, amountPaise: signupOrders.amountPaise })
      .from(signupOrders).where(eq(signupOrders.id, req.params.id)));
    const gateway = signupGateway(rc);
    if (!order?.gatewayOrderId || !gateway || gateway.name !== order.gateway) throw notFound('Order');
    const paid = await gateway.confirm(order.gatewayOrderId, req.body);
    if (!paid || (paid.amountPaise !== undefined && paid.amountPaise !== order.amountPaise)) throw new AppError(400, 'BAD_SIGNATURE', 'The payment could not be verified.');
    const result = await db.system((tx) => provisionOrder(tx, req.params.id, paid.paymentId));
    return { status: 'ready', ...result, appUrl: config.PUBLIC_APP_URL };
  });

  /** Local testing only: stands in for the payment window. */
  app.post('/public/signup/:id/test-pay', { schema: { tags, ...open, summary: 'Test payment (only when test payments are allowed)', params: id } }, async (req) => {
    const rc = await runtimeConfig(db, config);
    if (signupGateway(rc)?.name !== 'mock') throw notFound('Route');
    const result = await db.system(async (tx) => {
      const [order] = await orm(tx).select({ gatewayOrderId: signupOrders.gatewayOrderId }).from(signupOrders)
        .where(and(eq(signupOrders.id, req.params.id), eq(signupOrders.gateway, 'mock')));
      if (!order?.gatewayOrderId) throw notFound('Order');
      const paymentId = `pay_test_${order.gatewayOrderId.slice(-12)}`;
      return provisionOrder(tx, req.params.id, paymentId);
    });
    return { status: 'ready', ...result, appUrl: config.PUBLIC_APP_URL };
  });

  app.get('/public/signup/:id', { schema: { tags, ...open, summary: 'Is the school of this order ready (no personal details)', params: id } }, async (req) => db.system(async (tx) => {
    const [order] = await orm(tx).select({ status: signupOrders.status, code: schools.code }).from(signupOrders)
      .leftJoin(schools, eq(schools.id, signupOrders.schoolId)).where(eq(signupOrders.id, req.params.id));
    if (!order) throw notFound('Order');
    return { status: order.status === 'provisioned' ? 'ready' : 'waiting', schoolCode: order.code, appUrl: config.PUBLIC_APP_URL };
  }));
};

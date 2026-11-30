import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePlatform } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { conflict, notFound } from '../../core/errors.js';
import { audit } from '../../core/util.js';
import { gstPercent } from '../public/signup.service.js';
import { MODULES, MODULE_KEYS } from '../../core/modules.js';
import { SELLER_KEYS, sellerProfile } from '../schools/taxinvoice.js';
import { asc, count, desc, eq, getTableColumns, ne, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { plans, platformSettings, schools, signupOrders } from '../../db/schema.js';

const saveSetting = (tx: Tx, key: string, value: string, userId: string) =>
  orm(tx).insert(platformSettings).values({ key, value, updatedBy: userId })
    .onConflictDoUpdate({ target: platformSettings.key, set: { value, updatedBy: userId, updatedAt: sql`now()` } });

/** Plans are created and priced by the platform admin; the website and school list read them. */
const planBody = z.object({
  name: z.string().trim().min(2).max(40),
  tagline: z.string().trim().max(120).default(''),
  features: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  /** Per student per year, in paise, before GST. 0 = not sold online (or a free start). */
  pricePaise: z.number().int().min(0).max(10_000_000),
  minYearlyPaise: z.number().int().min(0).max(100_000_000).default(0),
  studentLimit: z.number().int().min(1).max(1_000_000).nullable().default(null),
  trialDays: z.number().int().min(0).max(365).default(0),
  isPublic: z.boolean().default(false),
  selfServe: z.boolean().default(false),
  popular: z.boolean().default(false),
  sort: z.number().int().min(0).max(999).default(0),
  /** Parts of the product this plan does not include. */
  excludedModules: z.array(z.enum(MODULE_KEYS as [string, ...string[]])).default([]),
});

const list = (tx: Tx) => {
  const q = orm(tx);
  const { createdAt, updatedAt, ...columns } = getTableColumns(plans);
  const onPlan = q.select({ n: count() }).from(schools).where(eq(schools.plan, plans.key));
  return q.select({ ...columns, schools: sql<number>`${onPlan}`.mapWith(Number) }).from(plans).orderBy(asc(plans.sort), asc(plans.name));
};

export const plansRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requirePlatform);
  const tags = ['Platform console'];

  const save = async (tx: Tx, key: string, b: z.infer<typeof planBody>) => {
    // Only one plan is highlighted.
    const q = orm(tx);
    if (b.popular) await q.update(plans).set({ popular: false }).where(ne(plans.key, key));
    await q.update(plans).set({
      name: b.name, tagline: b.tagline, features: b.features, pricePaise: b.pricePaise, minYearlyPaise: b.minYearlyPaise, studentLimit: b.studentLimit,
      trialDays: b.trialDays, isPublic: b.isPublic, selfServe: b.selfServe, popular: b.popular, sort: b.sort, excludedModules: b.excludedModules, updatedAt: sql`now()`,
    }).where(eq(plans.key, key));
  };

  app.get('/platform/plans', { schema: { tags, summary: 'All plans, with how many schools are on each' } },
    async () => db.system(async (tx) => ({ plans: await list(tx), gstPercent: await gstPercent(tx), modules: MODULES, seller: await sellerProfile(tx) })));

  const line = z.string().trim().max(200).default('');
  app.put('/platform/billing-profile', {
    schema: {
      tags, summary: 'Company details printed on tax invoices for plan payments',
      body: z.object({ name: line, gstin: z.union([z.literal(''), z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'A GSTIN has 15 characters, for example 09ABCDE1234F1Z5')]).default(''), address: line, state: line, sac: line }),
    },
  }, async (req) => db.system(async (tx) => {
    for (const key of SELLER_KEYS) {
      await saveSetting(tx, `billing.seller_${key}`, req.body[key], authOf(req).userId);
    }
    await audit(tx, req, { schoolId: null, userId: authOf(req).userId, action: 'platform.invoice_details_changed', entity: 'plan', meta: { gstin: req.body.gstin } });
    return sellerProfile(tx);
  }));

  app.post('/platform/plans', {
    schema: { tags, summary: 'Create a plan', body: planBody.extend({ key: z.string().regex(/^[a-z0-9_]{2,30}$/, 'Small letters, digits and _ only') }) },
  }, async (req, reply) => {
    await db.system(async (tx) => {
      const [row] = await orm(tx).insert(plans).values({ key: req.body.key, name: req.body.name }).onConflictDoNothing({ target: plans.key }).returning({ key: plans.key });
      if (!row) throw conflict('A plan with this short name already exists.');
      await save(tx, req.body.key, req.body);
      await audit(tx, req, { schoolId: null, userId: authOf(req).userId, action: 'platform.plan_created', entity: 'plan', entityId: req.body.key, meta: { name: req.body.name, pricePaise: req.body.pricePaise } });
    });
    reply.status(201);
    return { key: req.body.key };
  });

  app.put('/platform/plans/:key', { schema: { tags, summary: 'Change a plan (schools already on it keep it)', params: z.object({ key: z.string() }), body: planBody } },
    async (req) => db.system(async (tx) => {
      const [row] = await orm(tx).select({ key: plans.key }).from(plans).where(eq(plans.key, req.params.key)).for('update');
      if (!row) throw notFound('Plan');
      await save(tx, req.params.key, req.body);
      await audit(tx, req, { schoolId: null, userId: authOf(req).userId, action: 'platform.plan_updated', entity: 'plan', entityId: req.params.key, meta: { name: req.body.name, pricePaise: req.body.pricePaise, isPublic: req.body.isPublic } });
      return { ok: true };
    }));

  app.put('/platform/gst', { schema: { tags, summary: 'GST added to website purchases', body: z.object({ percent: z.number().min(0).max(40) }) } },
    async (req) => db.system(async (tx) => {
      await saveSetting(tx, 'billing.gst_percent', String(req.body.percent), authOf(req).userId);
      await audit(tx, req, { schoolId: null, userId: authOf(req).userId, action: 'platform.gst_changed', entity: 'plan', meta: req.body });
      return { percent: req.body.percent };
    }));

  app.get('/platform/signups', { schema: { tags, summary: 'Website purchases and free starts, newest first' } },
    async () => db.system((tx) => orm(tx).select({
      id: signupOrders.id, createdAt: signupOrders.createdAt, paidAt: signupOrders.paidAt, status: signupOrders.status, planKey: signupOrders.planKey,
      cycle: signupOrders.cycle, students: signupOrders.students, amountPaise: signupOrders.amountPaise, gateway: signupOrders.gateway,
      gatewayPaymentId: signupOrders.gatewayPaymentId, schoolName: sql<string>`${signupOrders.school}->>'name'`, city: sql<string>`${signupOrders.school}->>'city'`,
      adminName: signupOrders.adminName, adminEmail: signupOrders.adminEmail, adminPhone: signupOrders.adminPhone, utm: signupOrders.utm,
      schoolCode: schools.code, schoolId: signupOrders.schoolId,
    }).from(signupOrders).leftJoin(schools, eq(schools.id, signupOrders.schoolId)).orderBy(desc(signupOrders.createdAt)).limit(500)));
};

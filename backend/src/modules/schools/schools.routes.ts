import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, requirePlatform, schoolOf, withTenant } from '../../core/context.js';
import { AppError, notFound, badRequest, conflict } from '../../core/errors.js';
import { audit, isoDate } from '../../core/util.js';
import { MODULES, MODULE_KEYS } from '../../core/modules.js';
import { FEE_COLLECTION, provisionSchool } from './schools.service.js';
import { logoBytes, logoRow, readLogo } from './branding.js';
import { putObject, removeObject, storageOf } from '../../core/storage.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { addressOf, suggest, usable } from './subdomain.js';
import { and, count, desc, eq, gt, ilike, ne, or, sql } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { orm, pgCode } from '../../core/orm.js';
import { payments, plans, roles, schoolLogos, schools, students, users } from '../../db/schema.js';
import { newPassword } from '../../core/util.js';

const schoolBody = z.object({
  name: z.string().min(3).max(120),
  board: z.string().max(40).default('CBSE'),
  city: z.string().max(80).optional(),
  state: z.string().max(80).optional(),
  address: z.string().max(300).optional(),
  phone: z.string().max(20).optional(),
  email: z.string().email().optional().or(z.literal('').transform(() => undefined)),
});

const profile = {
  id: schools.id, code: schools.code, name: schools.name, board: schools.board, city: schools.city, state: schools.state,
  address: schools.address, phone: schools.phone, email: schools.email,
};

async function assertPlan(tx: Tx, key: string) {
  const [plan] = await orm(tx).select({ key: plans.key }).from(plans).where(eq(plans.key, key));
  if (!plan) throw notFound('Plan');
}

export const schoolsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;
  app.addHook('onRequest', app.authenticate);
  const tags = ['Schools (platform)'];

  // ── Platform admin: all tenants ─────────────────────────────────────────
  app.get('/platform/schools', {
    preHandler: requirePlatform,
    schema: { tags, summary: 'List all schools with usage', querystring: z.object({ q: z.string().optional() }) },
  }, async (req) => db.system((tx) => {
    const q = orm(tx);
    const like = req.query.q ? `%${req.query.q}%` : null;
    const enrolled = q.select({ n: count() }).from(students).where(and(eq(students.schoolId, schools.id), eq(students.status, 'active')));
    const staff = q.select({ n: count() }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(and(eq(users.schoolId, schools.id), ne(roles.key, 'parent')));
    const collected = q.select({ total: sql`coalesce(sum(${payments.amountPaise}), 0)` }).from(payments)
      .where(and(eq(payments.schoolId, schools.id), gt(payments.paidAt, sql`now() - interval '30 days'`)));
    return q.select({
      id: schools.id, code: schools.code, name: schools.name, city: schools.city, state: schools.state, board: schools.board, plan: schools.plan,
      status: schools.status, createdAt: schools.createdAt, paidUntil: schools.paidUntil,
      students: sql<number>`${enrolled}`.mapWith(Number), staff: sql<number>`${staff}`.mapWith(Number),
      collected30dPaise: sql<number>`${collected}`.mapWith(Number),
    }).from(schools).where(like ? or(ilike(schools.name, like), ilike(schools.code, like)) : undefined).orderBy(desc(schools.createdAt));
  }));

  app.post('/platform/schools', {
    preHandler: requirePlatform,
    schema: {
      tags, summary: 'Onboard a new school (creates roles, academic year and admin account)',
      body: schoolBody.extend({
        code: z.string().regex(/^[A-Za-z0-9-]{3,20}$/),
        plan: z.string().regex(/^[a-z0-9_]{2,30}$/).default('trial'),
        admin: z.object({ name: z.string().min(2), email: z.string().email(), phone: z.string().optional(), password: newPassword() }),
        academicYear: z.object({ name: z.string().min(4), startsOn: isoDate, endsOn: isoDate }),
        feeCollection: z.enum(FEE_COLLECTION).default('later'),
      }),
    },
  }, async (req, reply) => {
    const a = authOf(req);
    const result = await db.system(async (tx) => {
      await assertPlan(tx, req.body.plan);
      const r = await provisionSchool(tx, req.body);
      await audit(tx, req, { schoolId: r.schoolId, userId: a.userId, action: 'school.created', entity: 'school', entityId: r.schoolId, meta: { code: req.body.code } });
      return r;
    });
    return reply.status(201).send(result);
  });

  app.patch('/platform/schools/:id', {
    preHandler: requirePlatform,
    schema: {
      tags, summary: 'Suspend / reactivate a school or change plan',
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ status: z.enum(['active', 'suspended']).optional(), plan: z.string().regex(/^[a-z0-9_]{2,30}$/).optional(), paidUntil: isoDate.nullable().optional() }),
    },
  }, async (req) => db.system(async (tx) => {
    if (req.body.plan) {
      await assertPlan(tx, req.body.plan);
    }
    const q = orm(tx);
    const shown = { id: schools.id, status: schools.status, plan: schools.plan, paidUntil: schools.paidUntil };
    // A value left out keeps what is there; paidUntil: null clears it.
    const change = { status: req.body.status, plan: req.body.plan, paidUntil: req.body.paidUntil };
    const [row] = Object.values(change).some((v) => v !== undefined)
      ? await q.update(schools).set(change).where(eq(schools.id, req.params.id)).returning(shown)
      : await q.select(shown).from(schools).where(eq(schools.id, req.params.id));
    if (!row) throw notFound('School');
    await audit(tx, req, { schoolId: req.params.id, userId: authOf(req).userId, action: 'school.updated', entity: 'school', entityId: req.params.id, meta: req.body });
    return row;
  }));

  // ── Logo: every signed-in person of the school sees it ──────────────────
  app.get('/school/logo', { schema: { tags: ['School'], summary: 'Own school logo as a data URL, or null' } }, async (req) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, (tx) => logoRow(tx, schoolId));
    const data = await logoBytes(db, app.deps.config, row);
    return { logo: data ? `data:${row!.mime};base64,${data.toString('base64')}` : null };
  });

  app.put('/school/logo', {
    preHandler: requirePerm('settings.write'),
    schema: { tags: ['School'], summary: 'Set the school logo (PNG or JPEG, up to 300 KB)', body: z.object({ dataUrl: z.string().max(420_000) }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const logo = readLogo(req.body.dataUrl);
    const rc = await runtimeConfig(db, app.deps.config);
    const storage = storageOf(rc);
    const key = storage === 'db' ? null : `logos/${schoolId}-${Date.now()}.${logo.mime === 'image/png' ? 'png' : 'jpg'}`;
    // Outside storage is written before the database, never inside a transaction.
    if (storage !== 'db') {
      try {
        await putObject(rc, storage, key!, logo.data, logo.mime);
      } catch {
        throw new AppError(502, 'STORAGE_FAILED', 'The picture could not be saved in the chosen storage. Ask the platform administrator to check it.');
      }
    }
    const old = await withTenant(req, (tx) => logoRow(tx, schoolId));
    await withTenant(req, async (tx) => {
      const picture = { mime: logo.mime, data: storage === 'db' ? logo.data : null, storage, objectKey: key };
      await orm(tx).insert(schoolLogos).values({ schoolId, ...picture })
        .onConflictDoUpdate({ target: schoolLogos.schoolId, set: { ...picture, updatedAt: sql`now()` } });
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'school.logo_changed', entity: 'school', entityId: schoolId });
    });
    if (old && old.storage !== 'db' && old.objectKey !== key) await removeObject(rc, old.storage, old.objectKey!).catch(() => {});
    return { ok: true };
  });

  app.delete('/school/logo', { preHandler: requirePerm('settings.write'), schema: { tags: ['School'], summary: 'Remove the school logo' } }, async (req) => {
    const schoolId = schoolOf(req);
    const old = await withTenant(req, (tx) => logoRow(tx, schoolId));
    if (old && old.storage !== 'db') await removeObject(await runtimeConfig(db, app.deps.config), old.storage, old.objectKey!).catch(() => {});
    await withTenant(req, async (tx) => {
      await orm(tx).delete(schoolLogos).where(eq(schoolLogos.schoolId, schoolId));
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'school.logo_removed', entity: 'school', entityId: schoolId });
    });
    return { ok: true };
  });

  // ── The school's own web address ────────────────────────────────────────
  const addressView = async (schoolId: string) => db.system(async (tx) => {
    const q = orm(tx);
    const [s] = await q.select({ subdomain: schools.subdomain, name: schools.name, city: schools.city }).from(schools).where(eq(schools.id, schoolId));
    let suggestion = suggest(s!.name, s!.city);
    if (suggestion && !s!.subdomain) {
      const [taken] = await q.select({ id: schools.id }).from(schools).where(eq(schools.subdomain, suggestion));
      if (taken) suggestion = '';
    }
    return { subdomain: s!.subdomain, url: s!.subdomain ? addressOf(app.deps.config, s!.subdomain) : null, baseDomain: app.deps.config.BASE_DOMAIN ?? null, suggestion };
  });

  app.get('/school/web-address', { preHandler: requirePerm('settings.write'), schema: { tags: ['School'], summary: 'Own web address, if one was chosen' } },
    async (req) => addressView(schoolOf(req)));

  app.put('/school/web-address', {
    preHandler: requirePerm('settings.write'),
    config: { rateLimit: { max: app.deps.config.NODE_ENV === 'test' ? 10_000 : 20, timeWindow: '10 minutes' } },
    schema: { tags: ['School'], summary: 'Create, change or remove the school\'s web address', body: z.object({ subdomain: z.string().trim().toLowerCase().max(30).nullable() }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const name = req.body.subdomain;
    if (name !== null && !usable(name)) throw badRequest('Use 3 to 30 letters, digits or hyphens. Some names are reserved.');
    await withTenant(req, async (tx) => {
      try {
        await orm(tx).update(schools).set({ subdomain: name }).where(eq(schools.id, schoolId));
      } catch (err) {
        if (pgCode(err) === '23505') throw conflict('Another school already uses this name. Try another.');
        throw err;
      }
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'school.web_address', entity: 'school', entityId: schoolId, meta: { subdomain: name } });
    });
    return addressView(schoolId);
  });

  // ── School admin: switch parts of the product on or off ────────────────
  // The plan table is for the platform only, so the school's own switches are read together with it by the system.
  const modulesView = async (schoolId: string) => db.system(async (tx) => {
    const [row] = await orm(tx).select({ off: schools.disabledModules, left: plans.excludedModules }).from(schools)
      .leftJoin(plans, eq(plans.key, schools.plan)).where(eq(schools.id, schoolId));
    const notInPlan = new Set(row?.left ?? []);
    const off = new Set(row?.off ?? []);
    return {
      items: MODULE_KEYS.map((key) => ({ key, name: MODULES[key], inPlan: !notInPlan.has(key), enabled: !notInPlan.has(key) && !off.has(key) })),
    };
  });

  app.get('/school/modules', { preHandler: requirePerm('settings.read'), schema: { tags: ['School'], summary: 'Parts of the product, and whether each is on for this school' } },
    async (req) => modulesView(schoolOf(req)));

  app.put('/school/modules', {
    preHandler: requirePerm('settings.write'),
    schema: { tags: ['School'], summary: 'Switch parts of the product on or off for this school', body: z.object({ off: z.array(z.enum(MODULE_KEYS as [string, ...string[]])).max(MODULE_KEYS.length) }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const cur = await modulesView(schoolId);
    const off = [...new Set(req.body.off)].filter((k) => cur.items.find((i) => i.key === k)?.inPlan);
    await withTenant(req, async (tx) => {
      await orm(tx).update(schools).set({ disabledModules: off }).where(eq(schools.id, schoolId));
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'school.modules_changed', entity: 'school', entityId: schoolId, meta: { off } });
    });
    return modulesView(schoolId);
  });

  // ── School admin: own school profile ────────────────────────────────────
  app.get('/school', { schema: { tags: ['School'], summary: 'Own school profile' } }, async (req) => {
    schoolOf(req);
    return withTenant(req, async (tx) => {
      const [s] = await orm(tx).select({ ...profile, plan: schools.plan, status: schools.status, createdAt: schools.createdAt })
        .from(schools).where(eq(schools.id, sql`app_school_id()`));
      return s;
    });
  });

  app.put('/school', {
    preHandler: requirePerm('settings.write'),
    schema: { tags: ['School'], summary: 'Update own school profile', body: schoolBody },
  }, async (req) => {
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      const b = req.body;
      const [s] = await orm(tx).update(schools).set({
        name: b.name, board: b.board, city: b.city ?? null, state: b.state ?? null, address: b.address ?? null, phone: b.phone ?? null, email: b.email ?? null,
      }).where(eq(schools.id, schoolId)).returning(profile);
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'school.profile_updated', entity: 'school', entityId: schoolId });
      return s;
    });
  });
};

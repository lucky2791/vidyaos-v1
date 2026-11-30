import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, requirePlatform, schoolOf, withTenant } from '../../core/context.js';
import { AppError, notFound, badRequest, conflict } from '../../core/errors.js';
import { audit, isoDate } from '../../core/util.js';
import { FEE_COLLECTION, provisionSchool } from './schools.service.js';
import { logoBytes, logoRow, readLogo } from './branding.js';
import { putObject, removeObject, storageOf } from '../../core/storage.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { addressOf, suggest, usable } from './subdomain.js';

const schoolBody = z.object({
  name: z.string().min(3).max(120),
  board: z.string().max(40).default('CBSE'),
  city: z.string().max(80).optional(),
  state: z.string().max(80).optional(),
  address: z.string().max(300).optional(),
  phone: z.string().max(20).optional(),
  email: z.string().email().optional().or(z.literal('').transform(() => undefined)),
});

export const schoolsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;
  app.addHook('onRequest', app.authenticate);
  const tags = ['Schools (platform)'];

  // ── Platform admin: all tenants ─────────────────────────────────────────
  app.get('/platform/schools', {
    preHandler: requirePlatform,
    schema: { tags, summary: 'List all schools with usage', querystring: z.object({ q: z.string().optional() }) },
  }, async (req) => db.system((tx) => tx`
    select s.id, s.code, s.name, s.city, s.state, s.board, s.plan, s.status, s.created_at, s.paid_until,
      (select count(*)::int from students st where st.school_id = s.id and st.status = 'active') as students,
      (select count(*)::int from users u join roles r on r.id = u.role_id where u.school_id = s.id and r.key <> 'parent') as staff,
      (select coalesce(sum(amount_paise), 0) from payments p where p.school_id = s.id and p.paid_at > now() - interval '30 days') as collected_30d_paise
    from schools s
    where ${req.query.q ? tx`(s.name ilike ${'%' + req.query.q + '%'} or s.code ilike ${'%' + req.query.q + '%'})` : tx`true`}
    order by s.created_at desc`));

  app.post('/platform/schools', {
    preHandler: requirePlatform,
    schema: {
      tags, summary: 'Onboard a new school (creates roles, academic year and admin account)',
      body: schoolBody.extend({
        code: z.string().regex(/^[A-Za-z0-9-]{3,20}$/),
        plan: z.string().regex(/^[a-z0-9_]{2,30}$/).default('trial'),
        admin: z.object({ name: z.string().min(2), email: z.string().email(), phone: z.string().optional(), password: z.string().min(8) }),
        academicYear: z.object({ name: z.string().min(4), startsOn: isoDate, endsOn: isoDate }),
        feeCollection: z.enum(FEE_COLLECTION).default('later'),
      }),
    },
  }, async (req, reply) => {
    const a = authOf(req);
    const result = await db.system(async (tx) => {
      const [plan] = await tx`select 1 from plans where key = ${req.body.plan}`;
      if (!plan) throw notFound('Plan');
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
      const [plan] = await tx`select 1 from plans where key = ${req.body.plan}`;
      if (!plan) throw notFound('Plan');
    }
    const [row] = await tx`
      update schools set status = coalesce(${req.body.status ?? null}, status), plan = coalesce(${req.body.plan ?? null}, plan),
        paid_until = ${req.body.paidUntil === undefined ? tx`paid_until` : req.body.paidUntil}
      where id = ${req.params.id} returning id, status, plan, paid_until`;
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
      await tx`insert into school_logos (school_id, mime, data, storage, object_key) values (${schoolId}, ${logo.mime}, ${storage === 'db' ? logo.data : null}, ${storage}, ${key})
        on conflict (school_id) do update set mime = excluded.mime, data = excluded.data, storage = excluded.storage, object_key = excluded.object_key, updated_at = now()`;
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
      await tx`delete from school_logos where school_id = ${schoolId}`;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'school.logo_removed', entity: 'school', entityId: schoolId });
    });
    return { ok: true };
  });

  // ── The school's own web address ────────────────────────────────────────
  const addressView = async (schoolId: string) => db.system(async (tx) => {
    const [s] = await tx<{ subdomain: string | null; name: string; city: string | null }[]>`select subdomain, name, city from schools where id = ${schoolId}`;
    let suggestion = suggest(s!.name, s!.city);
    if (suggestion && !s!.subdomain) {
      const [taken] = await tx`select 1 from schools where subdomain = ${suggestion}`;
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
        await tx`update schools set subdomain = ${name} where id = ${schoolId}`;
      } catch (err: any) {
        if (err?.code === '23505') throw conflict('Another school already uses this name. Try another.');
        throw err;
      }
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'school.web_address', entity: 'school', entityId: schoolId, meta: { subdomain: name } });
    });
    return addressView(schoolId);
  });

  // ── School admin: own school profile ────────────────────────────────────
  app.get('/school', { schema: { tags: ['School'], summary: 'Own school profile' } }, async (req) => {
    schoolOf(req);
    return withTenant(req, async (tx) => {
      const [s] = await tx`select id, code, name, board, city, state, address, phone, email, plan, status, created_at from schools where id = app_school_id()`;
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
      const [s] = await tx`
        update schools set name = ${b.name}, board = ${b.board}, city = ${b.city ?? null}, state = ${b.state ?? null},
          address = ${b.address ?? null}, phone = ${b.phone ?? null}, email = ${b.email ?? null}
        where id = ${schoolId} returning id, code, name, board, city, state, address, phone, email`;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'school.profile_updated', entity: 'school', entityId: schoolId });
      return s;
    });
  });
};

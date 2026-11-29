import { randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePlatform } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { audit, enqueue, offsetOf, pageQuery } from '../../core/util.js';
import { hashPassword, normalizePhone } from '../auth/auth.service.js';

/**
 * The platform (Ethersoftex) console. Every route is for platform admins only and
 * runs across schools. Student and parent details are never returned here: only
 * counts, and the staff accounts that run each school.
 */
const PLANS = ['trial', 'standard', 'premium'] as const;
const id = z.object({ id: z.string().uuid() });
const userParams = z.object({ id: z.string().uuid(), userId: z.string().uuid() });
const newAdmin = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  phone: z.string().trim().max(20).optional(),
});

const temporaryPassword = () => `Vos@${randomBytes(6).toString('base64url')}`;

async function setPassword(tx: Tx, userId: string) {
  const password = temporaryPassword();
  await tx`update users set password_hash = ${await hashPassword(password)} where id = ${userId}`;
  await tx`update refresh_tokens set revoked_at = now() where user_id = ${userId} and revoked_at is null`;
  return password;
}

/** Prices per student per year, in paise, set by the platform. */
async function prices(tx: Tx) {
  const rows = await tx<{ key: string; value: string }[]>`select key, value from platform_settings where key like 'billing.price.%'`;
  const saved = new Map(rows.map((r) => [r.key.replace('billing.price.', ''), Number(r.value)]));
  return Object.fromEntries(PLANS.map((p) => [p, saved.get(p) ?? 0])) as Record<(typeof PLANS)[number], number>;
}

export const platformRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requirePlatform);
  const tags = ['Platform console'];

  const log = (tx: Tx, req: FastifyRequest, action: string, schoolId: string | null, entityId: string | null, meta?: Record<string, unknown>) =>
    audit(tx, req, { schoolId, userId: authOf(req).userId, action, entity: 'platform', entityId, meta });

  // ── Overview ──────────────────────────────────────────────────────────────
  app.get('/platform/overview', { schema: { tags, summary: 'Totals and trends across all schools' } }, async () => db.system(async (tx) => {
    const [totals] = await tx<any[]>`
      select
        (select count(*)::int from schools) as schools,
        (select count(*)::int from schools where status = 'active') as active_schools,
        (select count(*)::int from students where status = 'active') as students,
        (select count(*)::int from users u join roles r on r.id = u.role_id where r.key <> 'parent' and u.status = 'active') as staff,
        (select count(*)::int from users u join roles r on r.id = u.role_id where r.key = 'parent' and u.status = 'active') as parents,
        (select count(*)::int from users where last_login_at > now() - interval '7 days' and not is_platform_admin) as signed_in_7d,
        (select coalesce(sum(requests), 0)::int from ai_usage where month = to_char(now(), 'YYYY-MM')) as ai_requests,
        (select count(*)::int from outbox where status = 'failed') as failed_jobs`;
    const byPlan = await tx`select plan, count(*)::int as schools from schools group by plan order by plan`;
    const collections = await tx`
      select to_char(m, 'Mon') as label, coalesce((select sum(amount_paise) from payments where paid_at >= m and paid_at < m + interval '1 month'), 0) as amount_paise
      from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') m order by m`;
    const top = await tx`
      select s.id, s.name, s.city, count(st.id)::int as students from schools s
      left join students st on st.school_id = s.id and st.status = 'active' group by s.id order by students desc, s.name limit 5`;
    const quiet = await tx`
      select s.id, s.name, max(u.last_login_at) as last_login_at from schools s
      left join users u on u.school_id = s.id where s.status = 'active' group by s.id
      having coalesce(max(u.last_login_at), s.created_at) < now() - interval '14 days' order by 3 nulls first limit 5`;
    return { totals, byPlan, collections, top, quiet };
  }));

  // ── One school ────────────────────────────────────────────────────────────
  app.get('/platform/schools/:id', { schema: { tags, summary: 'Profile, usage and administrators of a school', params: id } }, async (req) => db.system(async (tx) => {
    const sid = req.params.id;
    const [school] = await tx<any[]>`select id, code, name, board, city, state, address, phone, email, plan, status, created_at from schools where id = ${sid}`;
    if (!school) throw notFound('School');
    const [usage] = await tx<any[]>`
      select
        (select count(*)::int from students where school_id = ${sid} and status = 'active') as students,
        (select count(*)::int from users u join roles r on r.id = u.role_id where u.school_id = ${sid} and r.key <> 'parent' and u.status = 'active') as staff,
        (select count(*)::int from users u join roles r on r.id = u.role_id where u.school_id = ${sid} and r.key = 'parent' and u.status = 'active') as parents,
        (select count(*)::int from users where school_id = ${sid} and last_login_at > now() - interval '7 days') as signed_in_7d,
        (select coalesce(sum(amount_paise), 0) from payments where school_id = ${sid} and paid_at > now() - interval '30 days') as collected_30d_paise,
        (select count(*)::int from circulars where school_id = ${sid} and published_at > now() - interval '30 days') as circulars_30d,
        (select count(distinct date)::int from attendance where school_id = ${sid} and date > current_date - 30) as attendance_days_30d,
        (select coalesce(sum(requests), 0)::int from ai_usage where school_id = ${sid} and month = to_char(now(), 'YYYY-MM')) as ai_requests`;
    const admins = await tx`
      select u.id, u.name, u.email, u.phone, u.status, u.last_login_at from users u join roles r on r.id = u.role_id
      where u.school_id = ${sid} and r.key = 'school_admin' order by u.status, u.name`;
    return { ...school, usage, admins };
  }));

  app.put('/platform/schools/:id', {
    schema: {
      tags, summary: 'Correct a school profile', params: id,
      body: z.object({
        name: z.string().trim().min(3).max(120), board: z.string().trim().min(1).max(40), city: z.string().trim().max(80).default(''),
        state: z.string().trim().max(80).default(''), address: z.string().trim().max(300).default(''), phone: z.string().trim().max(20).default(''),
        email: z.string().trim().email().max(120).or(z.literal('')).default(''),
      }),
    },
  }, async (req) => db.system(async (tx) => {
    const b = req.body;
    const [row] = await tx`update schools set name = ${b.name}, board = ${b.board}, city = ${b.city || null}, state = ${b.state || null},
      address = ${b.address || null}, phone = ${b.phone || null}, email = ${b.email || null} where id = ${req.params.id} returning id`;
    if (!row) throw notFound('School');
    await log(tx, req, 'platform.school_profile_updated', req.params.id, req.params.id);
    return { ok: true };
  }));

  /** Only the school's administrators can be managed from here. */
  async function schoolAdmin(tx: Tx, schoolId: string, userId: string) {
    const [u] = await tx<{ id: string; status: string }[]>`select u.id, u.status from users u join roles r on r.id = u.role_id
      where u.id = ${userId} and u.school_id = ${schoolId} and r.key = 'school_admin' for update of u`;
    if (!u) throw notFound('School administrator');
    return u;
  }

  app.post('/platform/schools/:id/admins', { schema: { tags, summary: 'Add a school administrator (returns a one-time password)', params: id, body: newAdmin } }, async (req, reply) => {
    const result = await db.system(async (tx) => {
      const [role] = await tx<{ id: string }[]>`select id from roles where school_id = ${req.params.id} and key = 'school_admin'`;
      if (!role) throw notFound('School');
      const email = req.body.email.toLowerCase();
      const phone = req.body.phone ? normalizePhone(req.body.phone) : null;
      const [taken] = await tx`select 1 from users where school_id = ${req.params.id} and (lower(email) = ${email} ${phone ? tx`or phone = ${phone}` : tx``})`;
      if (taken) throw conflict('Someone in this school already uses that email or phone.');
      const password = temporaryPassword();
      const [u] = await tx<{ id: string }[]>`insert into users (school_id, role_id, name, email, phone, password_hash, designation)
        values (${req.params.id}, ${role.id}, ${req.body.name}, ${email}, ${phone}, ${await hashPassword(password)}, 'Administrator') returning id`;
      await log(tx, req, 'platform.school_admin_added', req.params.id, u.id);
      return { id: u.id, tempPassword: password };
    });
    return reply.status(201).send(result);
  });

  app.post('/platform/schools/:id/admins/:userId/reset-password', { schema: { tags, summary: 'New one-time password for a school administrator', params: userParams } },
    async (req) => db.system(async (tx) => {
      await schoolAdmin(tx, req.params.id, req.params.userId);
      const tempPassword = await setPassword(tx, req.params.userId);
      await log(tx, req, 'platform.school_admin_password_reset', req.params.id, req.params.userId);
      return { tempPassword };
    }));

  app.patch('/platform/schools/:id/admins/:userId', {
    schema: { tags, summary: 'Enable or disable a school administrator', params: userParams, body: z.object({ status: z.enum(['active', 'disabled']) }) },
  }, async (req) => db.system(async (tx) => {
    await schoolAdmin(tx, req.params.id, req.params.userId);
    if (req.body.status === 'disabled') {
      const [other] = await tx`select 1 from users u join roles r on r.id = u.role_id
        where u.school_id = ${req.params.id} and r.key = 'school_admin' and u.status = 'active' and u.id <> ${req.params.userId}`;
      if (!other) throw badRequest('This is the school\'s only active administrator. Add another one first.');
      await tx`update refresh_tokens set revoked_at = now() where user_id = ${req.params.userId} and revoked_at is null`;
    }
    await tx`update users set status = ${req.body.status} where id = ${req.params.userId}`;
    await log(tx, req, 'platform.school_admin_status', req.params.id, req.params.userId, { status: req.body.status });
    return { ok: true };
  }));

  // ── Platform administrators ───────────────────────────────────────────────
  app.get('/platform/admins', { schema: { tags, summary: 'Platform administrators' } }, async (req) => db.system(async (tx) => {
    const rows = await tx<any[]>`select id, name, email, phone, status, last_login_at, created_at from users where is_platform_admin order by status, name`;
    return rows.map((r) => ({ ...r, me: r.id === authOf(req).userId }));
  }));

  app.post('/platform/admins', { schema: { tags, summary: 'Add a platform administrator (returns a one-time password)', body: newAdmin } }, async (req, reply) => {
    const result = await db.system(async (tx) => {
      const email = req.body.email.toLowerCase();
      const [taken] = await tx`select 1 from users where school_id is null and lower(email) = ${email}`;
      if (taken) throw conflict('A platform administrator already uses that email.');
      const password = temporaryPassword();
      const [u] = await tx<{ id: string }[]>`insert into users (name, email, phone, password_hash, is_platform_admin, designation)
        values (${req.body.name}, ${email}, ${req.body.phone ? normalizePhone(req.body.phone) : null}, ${await hashPassword(password)}, true, 'Platform Administrator') returning id`;
      await log(tx, req, 'platform.admin_added', null, u.id, { email });
      return { id: u.id, tempPassword: password };
    });
    return reply.status(201).send(result);
  });

  /** Another platform admin. Changing your own account here is refused, so nobody locks everyone out. */
  async function otherAdmin(tx: Tx, req: FastifyRequest, userId: string) {
    if (userId === authOf(req).userId) throw badRequest('Use "My account" for your own account.');
    const [u] = await tx`select id from users where id = ${userId} and is_platform_admin for update`;
    if (!u) throw notFound('Platform administrator');
  }

  app.patch('/platform/admins/:id', { schema: { tags, summary: 'Enable or disable a platform administrator', params: id, body: z.object({ status: z.enum(['active', 'disabled']) }) } },
    async (req) => db.system(async (tx) => {
      await otherAdmin(tx, req, req.params.id);
      await tx`update users set status = ${req.body.status} where id = ${req.params.id}`;
      if (req.body.status === 'disabled') await tx`update refresh_tokens set revoked_at = now() where user_id = ${req.params.id} and revoked_at is null`;
      await log(tx, req, 'platform.admin_status', null, req.params.id, { status: req.body.status });
      return { ok: true };
    }));

  app.post('/platform/admins/:id/reset-password', { schema: { tags, summary: 'New one-time password for another platform administrator', params: id } },
    async (req) => db.system(async (tx) => {
      await otherAdmin(tx, req, req.params.id);
      const tempPassword = await setPassword(tx, req.params.id);
      await log(tx, req, 'platform.admin_password_reset', null, req.params.id);
      return { tempPassword };
    }));

  // ── Usage and billing ─────────────────────────────────────────────────────
  app.get('/platform/billing', { schema: { tags, summary: 'Students per school and the yearly amount at the set prices (an estimate, not an invoice)' } },
    async () => db.system(async (tx) => {
      const price = await prices(tx);
      const rows = await tx<{ id: string; name: string; code: string; plan: (typeof PLANS)[number]; status: string; students: number; aiRequests: number }[]>`
        select s.id, s.name, s.code, s.plan, s.status,
          (select count(*)::int from students st where st.school_id = s.id and st.status = 'active') as students,
          (select coalesce(sum(requests), 0)::int from ai_usage a where a.school_id = s.id and a.month = to_char(now(), 'YYYY-MM')) as ai_requests
        from schools s order by s.name`;
      const schools = rows.map((r) => ({ ...r, yearlyPaise: r.status === 'active' ? r.students * price[r.plan] : 0 }));
      return { prices: price, schools, totalPaise: schools.reduce((sum, s) => sum + s.yearlyPaise, 0) };
    }));

  app.put('/platform/billing/prices', {
    schema: { tags, summary: 'Set the price per student per year of each plan, in paise', body: z.object({ trial: z.number().int().min(0).max(10_000_000), standard: z.number().int().min(0).max(10_000_000), premium: z.number().int().min(0).max(10_000_000) }) },
  }, async (req) => db.system(async (tx) => {
    for (const plan of PLANS) {
      await tx`insert into platform_settings (key, value, updated_by) values (${`billing.price.${plan}`}, ${String(req.body[plan])}, ${authOf(req).userId})
        on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
    }
    await log(tx, req, 'platform.prices_updated', null, null, req.body);
    return prices(tx);
  }));

  // ── Announcements to schools (staff only, never parents or students) ──────
  app.post('/platform/announcements', {
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    schema: {
      tags, summary: 'Send a notice to the administrators or all staff of schools',
      body: z.object({ title: z.string().trim().min(3).max(100), body: z.string().trim().min(3).max(500), audience: z.enum(['admins', 'staff']), schoolIds: z.array(z.string().uuid()).max(500).default([]) }),
    },
  }, async (req) => db.system(async (tx) => {
    const b = req.body;
    const rows = await tx<{ schoolId: string; userIds: string[] }[]>`
      select u.school_id, array_agg(u.id) as user_ids from users u join roles r on r.id = u.role_id join schools s on s.id = u.school_id
      where u.status = 'active' and s.status = 'active'
        and ${b.audience === 'admins' ? tx`r.key = 'school_admin'` : tx`r.key <> 'parent'`}
        ${b.schoolIds.length ? tx`and u.school_id in ${tx(b.schoolIds)}` : tx``}
      group by u.school_id`;
    if (!rows.length) throw badRequest('No active staff in the chosen schools.');
    for (const r of rows) {
      await enqueue(tx, r.schoolId, 'notify', { userIds: r.userIds, kind: 'platform', title: b.title, body: b.body, link: '/notifications' });
    }
    const people = rows.reduce((sum, r) => sum + r.userIds.length, 0);
    await log(tx, req, 'platform.announcement', null, null, { title: b.title, audience: b.audience, schools: rows.length, people });
    return { schools: rows.length, people };
  }));

  // ── Audit log across schools ──────────────────────────────────────────────
  app.get('/platform/audit', {
    schema: { tags, summary: 'Audit log of all schools and of the platform', querystring: pageQuery.extend({ schoolId: z.string().uuid().optional(), action: z.string().max(60).optional() }) },
  }, async (req) => db.system(async (tx) => {
    const q = req.query;
    const where = tx`${q.schoolId ? tx`a.school_id = ${q.schoolId}` : tx`true`} and ${q.action ? tx`a.action = ${q.action}` : tx`true`}`;
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from audit_log a where ${where}`;
    // The details column is left out: school entries can describe pupils and payments.
    const items = await tx`
      select a.id, a.action, a.created_at, a.ip, u.name as user_name, s.name as school_name,
        case when a.action like 'platform.%' then a.meta else '{}'::jsonb end as meta
      from audit_log a left join users u on u.id = a.user_id left join schools s on s.id = a.school_id
      where ${where} order by a.created_at desc, a.id desc limit ${q.pageSize} offset ${offsetOf(q)}`;
    const actions = (await tx<{ action: string }[]>`select distinct action from audit_log order by action`).map((r) => r.action);
    return { items, total, page: q.page, pageSize: q.pageSize, actions };
  }));
};

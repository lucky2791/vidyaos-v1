import { randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePlatform } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { PLATFORM_ROLES, PLATFORM_ROLE_KEYS } from '../../core/platformroles.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { audit, enqueue, offsetOf, pageQuery } from '../../core/util.js';
import { hashPassword, normalizePhone } from '../auth/auth.service.js';
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { orm, report } from '../../core/orm.js';
import { auditLog, refreshTokens, roles, schools, students, users } from '../../db/schema.js';

/**
 * The platform (Ethersoftex) console. Every route is for platform admins only and
 * runs across schools. Student and parent details are never returned here: only
 * counts, and the staff accounts that run each school.
 */
const id = z.object({ id: z.string().uuid() });
const userParams = z.object({ id: z.string().uuid(), userId: z.string().uuid() });
const newAdmin = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  phone: z.string().trim().max(20).optional(),
});

const temporaryPassword = () => `Vos@${randomBytes(6).toString('base64url')}`;
const signOut = (tx: Tx, userId: string) =>
  orm(tx).update(refreshTokens).set({ revokedAt: sql`now()` }).where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));

async function setPassword(tx: Tx, userId: string) {
  const password = temporaryPassword();
  await orm(tx).update(users).set({ passwordHash: await hashPassword(password), totpSecret: null, totpEnabledAt: null, totpLastStep: null }).where(eq(users.id, userId));
  await signOut(tx, userId);
  return password;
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
    const [totals] = await report(tx, sql`
      select
        (select count(*)::int from schools) as schools,
        (select count(*)::int from schools where status = 'active') as active_schools,
        (select count(*)::int from students where status = 'active') as students,
        (select count(*)::int from users u join roles r on r.id = u.role_id where r.key <> 'parent' and u.status = 'active') as staff,
        (select count(*)::int from users u join roles r on r.id = u.role_id where r.key = 'parent' and u.status = 'active') as parents,
        (select count(*)::int from users where last_login_at > now() - interval '7 days' and not is_platform_admin) as signed_in_7d,
        (select coalesce(sum(requests), 0)::int from ai_usage where month = to_char(now(), 'YYYY-MM')) as ai_requests,
        (select count(*)::int from outbox where status = 'failed') as failed_jobs`);
    const q = orm(tx);
    const byPlan = await q.select({ plan: schools.plan, schools: sql<number>`count(*)::int` }).from(schools).groupBy(schools.plan).orderBy(asc(schools.plan));
    const collections = await report(tx, sql`
      select to_char(m, 'Mon') as label, coalesce((select sum(amount_paise) from payments where paid_at >= m and paid_at < m + interval '1 month'), 0) as amount_paise
      from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') m order by m`);
    const enrolled = sql<number>`count(${students.id})::int`;
    const top = await q.select({ id: schools.id, name: schools.name, city: schools.city, students: enrolled }).from(schools)
      .leftJoin(students, and(eq(students.schoolId, schools.id), eq(students.status, 'active')))
      .groupBy(schools.id).orderBy(desc(enrolled), asc(schools.name)).limit(5);
    const lastSeen = sql<Date | null>`max(${users.lastLoginAt})`;
    const quiet = await q.select({ id: schools.id, name: schools.name, lastLoginAt: lastSeen.mapWith(users.lastLoginAt) }).from(schools)
      .leftJoin(users, eq(users.schoolId, schools.id)).where(eq(schools.status, 'active')).groupBy(schools.id)
      .having(sql`coalesce(${lastSeen}, ${schools.createdAt}) < now() - interval '14 days'`)
      .orderBy(sql`${lastSeen} nulls first`).limit(5);
    return { totals, byPlan, collections, top, quiet };
  }));

  // ── One school ────────────────────────────────────────────────────────────
  app.get('/platform/schools/:id', { schema: { tags, summary: 'Profile, usage and administrators of a school', params: id } }, async (req) => db.system(async (tx) => {
    const sid = req.params.id;
    const q = orm(tx);
    const [school] = await q.select({
      id: schools.id, code: schools.code, name: schools.name, board: schools.board, city: schools.city, state: schools.state, address: schools.address,
      phone: schools.phone, email: schools.email, plan: schools.plan, status: schools.status, paidUntil: schools.paidUntil, createdAt: schools.createdAt,
    }).from(schools).where(eq(schools.id, sid));
    if (!school) throw notFound('School');
    const [usage] = await report(tx, sql`
      select
        (select count(*)::int from students where school_id = ${sid} and status = 'active') as students,
        (select count(*)::int from users u join roles r on r.id = u.role_id where u.school_id = ${sid} and r.key <> 'parent' and u.status = 'active') as staff,
        (select count(*)::int from users u join roles r on r.id = u.role_id where u.school_id = ${sid} and r.key = 'parent' and u.status = 'active') as parents,
        (select count(*)::int from users where school_id = ${sid} and last_login_at > now() - interval '7 days') as signed_in_7d,
        (select coalesce(sum(amount_paise), 0) from payments where school_id = ${sid} and paid_at > now() - interval '30 days') as collected_30d_paise,
        (select count(*)::int from circulars where school_id = ${sid} and published_at > now() - interval '30 days') as circulars_30d,
        (select count(distinct date)::int from attendance where school_id = ${sid} and date > current_date - 30) as attendance_days_30d,
        (select coalesce(sum(requests), 0)::int from ai_usage where school_id = ${sid} and month = to_char(now(), 'YYYY-MM')) as ai_requests`);
    const admins = await q.select({ id: users.id, name: users.name, email: users.email, phone: users.phone, status: users.status, lastLoginAt: users.lastLoginAt })
      .from(users).innerJoin(roles, eq(roles.id, users.roleId))
      .where(and(eq(users.schoolId, sid), eq(roles.key, 'school_admin'))).orderBy(asc(users.status), asc(users.name));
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
    const [row] = await orm(tx).update(schools).set({
      name: b.name, board: b.board, city: b.city || null, state: b.state || null, address: b.address || null, phone: b.phone || null, email: b.email || null,
    }).where(eq(schools.id, req.params.id)).returning({ id: schools.id });
    if (!row) throw notFound('School');
    await log(tx, req, 'platform.school_profile_updated', req.params.id, req.params.id);
    return { ok: true };
  }));

  /** Only the school's administrators can be managed from here. */
  async function schoolAdmin(tx: Tx, schoolId: string, userId: string) {
    const [u] = await orm(tx).select({ id: users.id, status: users.status }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
      .where(and(eq(users.id, userId), eq(users.schoolId, schoolId), eq(roles.key, 'school_admin'))).for('update', { of: users });
    if (!u) throw notFound('School administrator');
    return u;
  }

  app.post('/platform/schools/:id/admins', { schema: { tags, summary: 'Add a school administrator (returns a one-time password)', params: id, body: newAdmin } }, async (req, reply) => {
    const result = await db.system(async (tx) => {
      const q = orm(tx);
      const [role] = await q.select({ id: roles.id }).from(roles).where(and(eq(roles.schoolId, req.params.id), eq(roles.key, 'school_admin')));
      if (!role) throw notFound('School');
      const email = req.body.email.toLowerCase();
      const phone = req.body.phone ? normalizePhone(req.body.phone) : null;
      const [taken] = await q.select({ id: users.id }).from(users)
        .where(and(eq(users.schoolId, req.params.id), or(sql`lower(${users.email}) = ${email}`, phone ? eq(users.phone, phone) : undefined)));
      if (taken) throw conflict('Someone in this school already uses that email or phone.');
      const password = temporaryPassword();
      const [created] = await q.insert(users)
        .values({ schoolId: req.params.id, roleId: role.id, name: req.body.name, email, phone, passwordHash: await hashPassword(password), designation: 'Administrator' })
        .returning({ id: users.id });
      const u = created!;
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
      const [other] = await orm(tx).select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
        .where(and(eq(users.schoolId, req.params.id), eq(roles.key, 'school_admin'), eq(users.status, 'active'), ne(users.id, req.params.userId)));
      if (!other) throw badRequest('This is the school\'s only active administrator. Add another one first.');
      await signOut(tx, req.params.userId);
    }
    await orm(tx).update(users).set({ status: req.body.status }).where(eq(users.id, req.params.userId));
    await log(tx, req, 'platform.school_admin_status', req.params.id, req.params.userId, { status: req.body.status });
    return { ok: true };
  }));

  // ── Platform administrators ───────────────────────────────────────────────
  app.get('/platform/admins', { schema: { tags, summary: 'Platform administrators' } }, async (req) => db.system(async (tx) => {
    const rows = await orm(tx).select({
      id: users.id, name: users.name, email: users.email, phone: users.phone, status: users.status, lastLoginAt: users.lastLoginAt, createdAt: users.createdAt,
      role: users.platformRole,
    }).from(users).where(eq(users.isPlatformAdmin, true)).orderBy(asc(users.status), asc(users.name));
    return rows.map((r) => ({ ...r, roleName: PLATFORM_ROLES[r.role as keyof typeof PLATFORM_ROLES]?.name ?? r.role, me: r.id === authOf(req).userId }));
  }));

  app.post('/platform/admins', { schema: { tags, summary: 'Add a platform administrator (returns a one-time password)', body: newAdmin.extend({ role: z.enum(PLATFORM_ROLE_KEYS).default('viewer') }) } }, async (req, reply) => {
    const result = await db.system(async (tx) => {
      const email = req.body.email.toLowerCase();
      const q = orm(tx);
      const [taken] = await q.select({ id: users.id }).from(users).where(and(isNull(users.schoolId), sql`lower(${users.email}) = ${email}`));
      if (taken) throw conflict('A platform administrator already uses that email.');
      const password = temporaryPassword();
      const [created] = await q.insert(users).values({
        name: req.body.name, email, phone: req.body.phone ? normalizePhone(req.body.phone) : null, passwordHash: await hashPassword(password),
        isPlatformAdmin: true, platformRole: req.body.role, designation: 'Platform Administrator',
      }).returning({ id: users.id });
      const u = created!;
      await log(tx, req, 'platform.admin_added', null, u.id, { email, role: req.body.role });
      return { id: u.id, tempPassword: password };
    });
    return reply.status(201).send(result);
  });

  /** Another platform admin. Changing your own account here is refused, so nobody locks everyone out. */
  async function otherAdmin(tx: Tx, req: FastifyRequest, userId: string) {
    if (userId === authOf(req).userId) throw badRequest('Use "My account" for your own account.');
    const [u] = await orm(tx).select({ id: users.id }).from(users).where(and(eq(users.id, userId), eq(users.isPlatformAdmin, true))).for('update');
    if (!u) throw notFound('Platform administrator');
  }

  app.patch('/platform/admins/:id', { schema: { tags, summary: 'Enable or disable a platform administrator', params: id, body: z.object({ status: z.enum(['active', 'disabled']) }) } },
    async (req) => db.system(async (tx) => {
      await otherAdmin(tx, req, req.params.id);
      await orm(tx).update(users).set({ status: req.body.status }).where(eq(users.id, req.params.id));
      if (req.body.status === 'disabled') await signOut(tx, req.params.id);
      await log(tx, req, 'platform.admin_status', null, req.params.id, { status: req.body.status });
      return { ok: true };
    }));

  app.put('/platform/admins/:id', { schema: { tags, summary: 'Correct the name, email or mobile of a platform administrator (also your own)', params: id, body: newAdmin } },
    async (req) => db.system(async (tx) => {
      const q = orm(tx);
      const [u] = await q.select({ id: users.id }).from(users).where(and(eq(users.id, req.params.id), eq(users.isPlatformAdmin, true))).for('update');
      if (!u) throw notFound('Platform administrator');
      const email = req.body.email.toLowerCase();
      const phone = req.body.phone ? normalizePhone(req.body.phone) : null;
      const [taken] = await q.select({ id: users.id }).from(users)
        .where(and(isNull(users.schoolId), ne(users.id, u.id), or(sql`lower(${users.email}) = ${email}`, phone ? eq(users.phone, phone) : undefined)));
      if (taken) throw conflict('Another platform administrator already uses that email or mobile.');
      await q.update(users).set({ name: req.body.name, email, phone }).where(eq(users.id, u.id));
      await log(tx, req, 'platform.admin_updated', null, u.id, { email });
      return { ok: true };
    }));

  app.put('/platform/admins/:id/role', { schema: { tags, summary: 'Change the platform role of another administrator', params: id, body: z.object({ role: z.enum(PLATFORM_ROLE_KEYS) }) } },
    async (req) => db.system(async (tx) => {
      await otherAdmin(tx, req, req.params.id);
      await orm(tx).update(users).set({ platformRole: req.body.role }).where(eq(users.id, req.params.id));
      await log(tx, req, 'platform.admin_role', null, req.params.id, { role: req.body.role });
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
  app.get('/platform/billing', { schema: { tags, summary: 'Students per school and the yearly amount at the plan prices (an estimate, not an invoice)' } },
    async () => db.system(async (tx) => {
      const perSchool = await report<{ id: string; name: string; code: string; plan: string; status: string; paidUntil: string | null; students: number; aiRequests: number; smsSent: number; yearlyPaise: string }>(tx, sql`
        select s.id, s.name, s.code, p.name as plan, s.status, s.paid_until,
          c.students,
          (select coalesce(sum(requests), 0)::int from ai_usage a where a.school_id = s.id and a.month = to_char(now(), 'YYYY-MM')) as ai_requests,
          coalesce((select value from counters n where n.school_id = s.id and n.key = 'sms:' || to_char(now(), 'YYYY-MM')), 0)::int as sms_sent,
          case when s.status <> 'active' or p.price_paise = 0 then 0 else greatest(c.students::bigint * p.price_paise, p.min_yearly_paise) end as yearly_paise
        from schools s join plans p on p.key = s.plan
        cross join lateral (select count(*)::int as students from students st where st.school_id = s.id and st.status = 'active') c
        order by s.name`);
      const rows = perSchool.map((r) => ({ ...r, yearlyPaise: Number(r.yearlyPaise) }));
      return { schools: rows, totalPaise: rows.reduce((sum, r) => sum + r.yearlyPaise, 0) };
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
    const rows = await orm(tx).select({ schoolId: sql<string>`${users.schoolId}`, userIds: sql<string[]>`array_agg(${users.id})` })
      .from(users).innerJoin(roles, eq(roles.id, users.roleId)).innerJoin(schools, eq(schools.id, users.schoolId))
      .where(and(
        eq(users.status, 'active'), eq(schools.status, 'active'),
        b.audience === 'admins' ? eq(roles.key, 'school_admin') : ne(roles.key, 'parent'),
        b.schoolIds.length ? inArray(users.schoolId, b.schoolIds) : undefined,
      ))
      .groupBy(users.schoolId);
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
    const db_ = orm(tx);
    const where = and(q.schoolId ? eq(auditLog.schoolId, q.schoolId) : undefined, q.action ? eq(auditLog.action, q.action) : undefined);
    const total = await db_.$count(auditLog, where);
    // The details column is left out: school entries can describe pupils and payments.
    const items = await db_.select({
      id: auditLog.id, action: auditLog.action, createdAt: auditLog.createdAt, ip: auditLog.ip, userName: users.name, schoolName: schools.name,
      meta: sql<unknown>`case when ${auditLog.action} like 'platform.%' then ${auditLog.meta} else '{}'::jsonb end`,
    }).from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.userId))
      .leftJoin(schools, eq(schools.id, auditLog.schoolId))
      .where(where).orderBy(desc(auditLog.createdAt), desc(auditLog.id)).limit(q.pageSize).offset(offsetOf(q));
    const actions = (await db_.selectDistinct({ action: auditLog.action }).from(auditLog).orderBy(asc(auditLog.action))).map((r) => r.action);
    return { items, total, page: q.page, pageSize: q.pageSize, actions };
  }));
};

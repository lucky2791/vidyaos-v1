import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import type { AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { ALL_PERMISSIONS, PERMISSIONS, PARENT_ROLE } from '../../core/permissions.js';
import { audit, newPassword, offsetOf, pageQuery } from '../../core/util.js';
import { hashPassword, normalizePhone } from '../auth/auth.service.js';
import { and, asc, count, desc, eq, ilike, isNull, ne, or, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { classes, refreshTokens, roles, sections, users } from '../../db/schema.js';

const staffBody = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().email().max(120),
  phone: z.string().min(10).max(16).optional().or(z.literal('').transform(() => undefined)),
  designation: z.string().max(80).optional(),
  roleId: z.string().uuid(),
});

const roleBody = z.object({
  name: z.string().min(2).max(60),
  description: z.string().max(200).optional(),
  permissions: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])),
});

/**
 * Nobody hands out, or takes over, more access than they have. The school admin
 * is the top of a school and may manage everything in it.
 */
const within = (a: AuthContext, permissions: string[]) => a.roleKey === 'school_admin' || permissions.every((p) => a.permissions.has(p));
const requireWithin = (a: AuthContext, permissions: string[], message: string) => { if (!within(a, permissions)) throw forbidden(message); };
const CANNOT_GIVE = 'You cannot give more access than you have yourself.';
const CANNOT_TOUCH = 'This person or role has more access than you, so you cannot change it.';

/** A user of this school with what their role allows. */
async function memberOf(tx: Tx, schoolId: string, userId: string) {
  const [u] = await orm(tx).select({ id: users.id, roleId: users.roleId, roleKey: roles.key, permissions: roles.permissions })
    .from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(and(eq(users.id, userId), eq(users.schoolId, schoolId)));
  if (!u) throw notFound('User');
  return u;
}

async function roleOf(tx: Tx, roleId: string) {
  const [role] = await orm(tx).select({ key: roles.key, permissions: roles.permissions }).from(roles).where(eq(roles.id, roleId));
  if (!role) throw notFound('Role');
  return role;
}

const signOutEverywhere = (tx: Tx, userId: string) =>
  orm(tx).update(refreshTokens).set({ revokedAt: sql`now()` }).where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));

export const usersRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);

  // ── Staff ───────────────────────────────────────────────────────────────
  app.get('/users', {
    preHandler: requirePerm('users.read'),
    schema: {
      tags: ['Users'], summary: 'List staff (not parents) with search and filters',
      querystring: pageQuery.extend({ q: z.string().optional(), roleId: z.string().uuid().optional(), status: z.enum(['active', 'disabled']).optional() }),
    },
  }, async (req) => withTenant(req, async (tx) => {
    const q = req.query;
    const db = orm(tx);
    const like = q.q ? `%${q.q}%` : null;
    const where = and(
      ne(roles.key, PARENT_ROLE),
      like ? or(ilike(users.name, like), ilike(users.email, like), ilike(users.phone, like)) : undefined,
      q.roleId ? eq(users.roleId, q.roleId) : undefined,
      q.status ? eq(users.status, q.status) : undefined,
    );
    const [found] = await db.select({ total: count() }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(where);
    const heads = db.select({ names: sql`coalesce(array_agg(${classes.name} || '-' || ${sections.name} order by ${classes.grade}, ${sections.name}), '{}')` })
      .from(sections).innerJoin(classes, eq(classes.id, sections.classId)).where(eq(sections.classTeacherId, users.id));
    const items = await db.select({
      id: users.id, name: users.name, email: users.email, phone: users.phone, designation: users.designation, status: users.status,
      lastLoginAt: users.lastLoginAt, createdAt: users.createdAt, roleId: sql<string>`${roles.id}`, roleName: sql<string>`${roles.name}`, roleKey: roles.key,
      sections: sql<string[]>`${heads}`,
    }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(where).orderBy(asc(users.name)).limit(q.pageSize).offset(offsetOf(q));
    return { items, total: found!.total, page: q.page, pageSize: q.pageSize };
  }));

  app.post('/users', {
    preHandler: requirePerm('users.write'),
    schema: {
      tags: ['Users'], summary: 'Add a staff member. Returns a one-time temporary password if none given.',
      body: staffBody.extend({ password: newPassword().optional() }),
    },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    const tempPassword = b.password ? undefined : `Vos@${randomBytes(4).toString('hex')}`;
    const user = await withTenant(req, async (tx) => {
      const role = await roleOf(tx, b.roleId);
      if (role.key === PARENT_ROLE) throw badRequest('Parents are added from the student profile (guardians).');
      requireWithin(authOf(req), role.permissions, CANNOT_GIVE);
      const [created] = await orm(tx).insert(users).values({
        schoolId, roleId: b.roleId, name: b.name, email: b.email.toLowerCase(), phone: b.phone ? normalizePhone(b.phone) : null,
        designation: b.designation ?? null, passwordHash: await hashPassword(b.password ?? tempPassword!),
      }).returning({ id: users.id, name: users.name, email: users.email, phone: users.phone, designation: users.designation, status: users.status });
      const u = created!;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'user.created', entity: 'user', entityId: u.id, meta: { email: u.email } });
      return u;
    });
    return reply.status(201).send({ ...user, tempPassword });
  });

  app.put('/users/:id', {
    preHandler: requirePerm('users.write'),
    schema: { tags: ['Users'], summary: 'Update a staff member', params: z.object({ id: z.string().uuid() }), body: staffBody.extend({ status: z.enum(['active', 'disabled']) }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const a = authOf(req);
    const b = req.body;
    if (req.params.id === a.userId && b.status === 'disabled') throw badRequest('You cannot disable your own account.');
    return withTenant(req, async (tx) => {
      const target = await memberOf(tx, schoolId, req.params.id);
      requireWithin(a, target.permissions, CANNOT_TOUCH);
      if (b.roleId !== target.roleId) {
        if (target.id === a.userId) throw badRequest('You cannot change your own role.');
        const role = await roleOf(tx, b.roleId);
        if (role.key === PARENT_ROLE) throw badRequest('Parents are added from the student profile (guardians).');
        requireWithin(a, role.permissions, CANNOT_GIVE);
      }
      const [u] = await orm(tx).update(users).set({
        name: b.name, email: b.email.toLowerCase(), phone: b.phone ? normalizePhone(b.phone) : null,
        designation: b.designation ?? null, roleId: b.roleId, status: b.status,
      }).where(and(eq(users.id, req.params.id), eq(users.schoolId, schoolId)))
        .returning({ id: users.id, name: users.name, email: users.email, phone: users.phone, designation: users.designation, status: users.status, roleId: users.roleId });
      if (!u) throw notFound('User');
      if (b.status === 'disabled') await signOutEverywhere(tx, u.id);
      await audit(tx, req, { schoolId, userId: a.userId, action: 'user.updated', entity: 'user', entityId: u.id, meta: { status: b.status } });
      return u;
    });
  });

  app.post('/users/:id/reset-password', {
    preHandler: requirePerm('users.write'),
    schema: { tags: ['Users'], summary: 'Generate a new temporary password and sign the user out everywhere', params: z.object({ id: z.string().uuid() }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const temp = `Vos@${randomBytes(4).toString('hex')}`;
    return withTenant(req, async (tx) => {
      requireWithin(authOf(req), (await memberOf(tx, schoolId, req.params.id)).permissions, CANNOT_TOUCH);
      const [u] = await orm(tx).update(users).set({ passwordHash: await hashPassword(temp), totpSecret: null, totpEnabledAt: null, totpLastStep: null })
        .where(and(eq(users.id, req.params.id), eq(users.schoolId, schoolId))).returning({ id: users.id });
      if (!u) throw notFound('User');
      await signOutEverywhere(tx, u.id);
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'user.password_reset', entity: 'user', entityId: u.id });
      return { tempPassword: temp };
    });
  });

  // ── Roles & permissions ───────────────────────────────────────────────────
  app.get('/roles', {
    preHandler: requirePerm('users.read'),
    schema: { tags: ['Roles'], summary: 'Roles with member counts' },
  }, async (req) => withTenant(req, (tx) => {
    const q = orm(tx);
    const members = q.select({ n: count() }).from(users).where(eq(users.roleId, roles.id));
    return q.select({
      id: roles.id, key: roles.key, name: roles.name, description: roles.description, permissions: roles.permissions, isSystem: roles.isSystem,
      members: sql<number>`${members}`.mapWith(Number),
    }).from(roles).orderBy(desc(roles.isSystem), asc(roles.name));
  }));

  app.get('/roles/permissions', {
    preHandler: requirePerm('users.read'),
    schema: { tags: ['Roles'], summary: 'Permission catalogue' },
  }, async () => Object.entries(PERMISSIONS).map(([key, label]) => ({ key, label, group: key.split('.')[0] })));

  app.post('/roles', {
    preHandler: requirePerm('roles.write'),
    schema: { tags: ['Roles'], summary: 'Create a custom role', body: roleBody },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const key = req.body.name.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'custom';
    requireWithin(authOf(req), req.body.permissions, CANNOT_GIVE);
    const row = await withTenant(req, async (tx) => {
      const [created] = await orm(tx).insert(roles)
        .values({ schoolId, key, name: req.body.name, description: req.body.description ?? null, permissions: req.body.permissions }).returning();
      const r = created!;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'role.created', entity: 'role', entityId: r.id });
      return r;
    });
    return reply.status(201).send(row);
  });

  app.put('/roles/:id', {
    preHandler: requirePerm('roles.write'),
    schema: { tags: ['Roles'], summary: 'Edit role name and permissions', params: z.object({ id: z.string().uuid() }), body: roleBody },
  }, async (req) => {
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      const existing = await roleOf(tx, req.params.id);
      requireWithin(authOf(req), existing.permissions, CANNOT_TOUCH);
      requireWithin(authOf(req), req.body.permissions, CANNOT_GIVE);
      if (existing.key === 'school_admin' && !req.body.permissions.includes('roles.write')) {
        throw badRequest('School Admin must keep the "roles.write" permission, or nobody could fix roles again.');
      }
      if (existing.key === PARENT_ROLE) throw badRequest('Parent access is fixed: parents only see their own children.');
      const [updated] = await orm(tx).update(roles)
        .set({ name: req.body.name, description: req.body.description ?? null, permissions: req.body.permissions })
        .where(eq(roles.id, req.params.id)).returning();
      const r = updated!;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'role.updated', entity: 'role', entityId: r.id, meta: { permissions: r.permissions } });
      return r;
    });
  });

  app.delete('/roles/:id', {
    preHandler: requirePerm('roles.write'),
    schema: { tags: ['Roles'], summary: 'Delete a custom role with no members', params: z.object({ id: z.string().uuid() }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      const q = orm(tx);
      const [r] = await q.select({ isSystem: roles.isSystem, permissions: roles.permissions }).from(roles).where(eq(roles.id, req.params.id));
      if (!r) throw notFound('Role');
      if (r.isSystem) throw badRequest('System roles cannot be deleted.');
      requireWithin(authOf(req), r.permissions, CANNOT_TOUCH);
      if (await q.$count(users, eq(users.roleId, req.params.id))) throw conflict('Move the members to another role first.');
      await q.delete(roles).where(eq(roles.id, req.params.id));
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'role.deleted', entity: 'role', entityId: req.params.id });
      return { ok: true };
    });
  });
};

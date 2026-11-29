import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import type { AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { ALL_PERMISSIONS, PERMISSIONS, PARENT_ROLE } from '../../core/permissions.js';
import { audit, offsetOf, pageQuery } from '../../core/util.js';
import { hashPassword, normalizePhone } from '../auth/auth.service.js';

const staffBody = z.object({
  name: z.string().min(2).max(100),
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
  const [u] = await tx<{ id: string; roleId: string; roleKey: string; permissions: string[] }[]>`
    select u.id, u.role_id, r.key as role_key, r.permissions from users u join roles r on r.id = u.role_id
    where u.id = ${userId} and u.school_id = ${schoolId}`;
  if (!u) throw notFound('User');
  return u;
}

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
    const where = tx`
      r.key <> ${PARENT_ROLE}
      ${q.q ? tx`and (u.name ilike ${'%' + q.q + '%'} or u.email ilike ${'%' + q.q + '%'} or u.phone ilike ${'%' + q.q + '%'})` : tx``}
      ${q.roleId ? tx`and u.role_id = ${q.roleId}` : tx``}
      ${q.status ? tx`and u.status = ${q.status}` : tx``}`;
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from users u join roles r on r.id = u.role_id where ${where}`;
    const items = await tx`
      select u.id, u.name, u.email, u.phone, u.designation, u.status, u.last_login_at, u.created_at,
             r.id as role_id, r.name as role_name, r.key as role_key,
             (select coalesce(array_agg(c.name || '-' || se.name order by c.grade, se.name), '{}')
                from sections se join classes c on c.id = se.class_id where se.class_teacher_id = u.id) as sections
      from users u join roles r on r.id = u.role_id
      where ${where} order by u.name limit ${q.pageSize} offset ${offsetOf(q)}`;
    return { items, total, page: q.page, pageSize: q.pageSize };
  }));

  app.post('/users', {
    preHandler: requirePerm('users.write'),
    schema: {
      tags: ['Users'], summary: 'Add a staff member. Returns a one-time temporary password if none given.',
      body: staffBody.extend({ password: z.string().min(8).max(200).optional() }),
    },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    const tempPassword = b.password ? undefined : `Vos@${randomBytes(4).toString('hex')}`;
    const user = await withTenant(req, async (tx) => {
      const [role] = await tx`select key, permissions from roles where id = ${b.roleId}`;
      if (!role) throw notFound('Role');
      if (role.key === PARENT_ROLE) throw badRequest('Parents are added from the student profile (guardians).');
      requireWithin(authOf(req), role.permissions, CANNOT_GIVE);
      const [u] = await tx`
        insert into users (school_id, role_id, name, email, phone, designation, password_hash)
        values (${schoolId}, ${b.roleId}, ${b.name}, ${b.email.toLowerCase()}, ${b.phone ? normalizePhone(b.phone) : null},
                ${b.designation ?? null}, ${await hashPassword(b.password ?? tempPassword!)})
        returning id, name, email, phone, designation, status`;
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
        const [role] = await tx`select key, permissions from roles where id = ${b.roleId}`;
        if (!role) throw notFound('Role');
        if (role.key === PARENT_ROLE) throw badRequest('Parents are added from the student profile (guardians).');
        requireWithin(a, role.permissions, CANNOT_GIVE);
      }
      const [u] = await tx`
        update users set name = ${b.name}, email = ${b.email.toLowerCase()}, phone = ${b.phone ? normalizePhone(b.phone) : null},
          designation = ${b.designation ?? null}, role_id = ${b.roleId}, status = ${b.status}
        where id = ${req.params.id} and school_id = ${schoolId} returning id, name, email, phone, designation, status, role_id`;
      if (!u) throw notFound('User');
      if (b.status === 'disabled') await tx`update refresh_tokens set revoked_at = now() where user_id = ${u.id} and revoked_at is null`;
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
      const [u] = await tx`update users set password_hash = ${await hashPassword(temp)}, totp_secret = null, totp_enabled_at = null, totp_last_step = null where id = ${req.params.id} and school_id = ${schoolId} returning id`;
      if (!u) throw notFound('User');
      await tx`update refresh_tokens set revoked_at = now() where user_id = ${u.id} and revoked_at is null`;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'user.password_reset', entity: 'user', entityId: u.id });
      return { tempPassword: temp };
    });
  });

  // ── Roles & permissions ───────────────────────────────────────────────────
  app.get('/roles', {
    preHandler: requirePerm('users.read'),
    schema: { tags: ['Roles'], summary: 'Roles with member counts' },
  }, async (req) => withTenant(req, (tx) => tx`
    select r.id, r.key, r.name, r.description, r.permissions, r.is_system,
           (select count(*)::int from users u where u.role_id = r.id) as members
    from roles r order by r.is_system desc, r.name`));

  app.get('/roles/permissions', {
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
      const [r] = await tx`
        insert into roles (school_id, key, name, description, permissions)
        values (${schoolId}, ${key}, ${req.body.name}, ${req.body.description ?? null}, ${req.body.permissions}) returning *`;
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
      const [existing] = await tx`select key, permissions from roles where id = ${req.params.id}`;
      if (!existing) throw notFound('Role');
      requireWithin(authOf(req), existing.permissions, CANNOT_TOUCH);
      requireWithin(authOf(req), req.body.permissions, CANNOT_GIVE);
      if (existing.key === 'school_admin' && !req.body.permissions.includes('roles.write')) {
        throw badRequest('School Admin must keep the "roles.write" permission, or nobody could fix roles again.');
      }
      if (existing.key === PARENT_ROLE) throw badRequest('Parent access is fixed: parents only see their own children.');
      const [r] = await tx`
        update roles set name = ${req.body.name}, description = ${req.body.description ?? null}, permissions = ${req.body.permissions}
        where id = ${req.params.id} returning *`;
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
      const [r] = await tx`select is_system, permissions, (select count(*)::int from users where role_id = roles.id) as members from roles where id = ${req.params.id}`;
      if (!r) throw notFound('Role');
      if (r.isSystem) throw badRequest('System roles cannot be deleted.');
      requireWithin(authOf(req), r.permissions, CANNOT_TOUCH);
      if (r.members > 0) throw conflict('Move the members to another role first.');
      await tx`delete from roles where id = ${req.params.id}`;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'role.deleted', entity: 'role', entityId: req.params.id });
      return { ok: true };
    });
  });
};

import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db, Tx } from './db.js';
import { forbidden, unauthorized } from './errors.js';
import type { Permission } from './permissions.js';
import { areaOf, platformRole } from './platformroles.js';
import type { Config } from '../config.js';
import type { SchoolCache } from './cache.js';
import type { ErrorLog } from './errorlog.js';

/** Who is calling. Built once per request from the access token + a fresh DB lookup. */
export interface AuthContext {
  userId: string;
  schoolId: string | null;
  name: string;
  roleKey: string | null;
  permissions: Set<string>;
  isPlatformAdmin: boolean;
  platformRole: string | null;
  isParent: boolean;
}

export interface AppDeps {
  db: Db;
  config: Config;
  cache: SchoolCache;
  errors: ErrorLog;
}

declare module 'fastify' {
  interface FastifyInstance {
    deps: AppDeps;
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
  interface FastifyRequest {
    auth: AuthContext;
  }
}

/** Returns the auth context or throws 401. */
export function authOf(req: FastifyRequest): AuthContext {
  if (!req.auth) throw unauthorized();
  return req.auth;
}

/** The caller's school id; throws if the caller is a platform user outside a school. */
export function schoolOf(req: FastifyRequest): string {
  const a = authOf(req);
  if (!a.schoolId) throw forbidden('This action needs a school account.');
  return a.schoolId;
}

export function can(a: AuthContext, perm: Permission) {
  return a.permissions.has(perm);
}

/** preHandler: the caller must hold at least one of the permissions. */
export function requirePerm(...perms: Permission[]) {
  return async (req: FastifyRequest) => {
    const a = authOf(req);
    if (!perms.some((p) => a.permissions.has(p))) throw forbidden();
  };
}

/** preHandler: only platform (Ethersoftex) admins, and only the areas their platform role holds. */
export async function requirePlatform(req: FastifyRequest) {
  const a = authOf(req);
  if (!a.isPlatformAdmin) throw forbidden('Only platform administrators can do this.');
  const role = platformRole(a.platformRole);
  if (!role.areas.includes(areaOf(req.method, req.routeOptions.url ?? ''))) {
    throw forbidden(`Your platform role (${role.name}) does not include this.`);
  }
}

/** Runs fn in the caller's tenant transaction. */
export function withTenant<T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const a = authOf(req);
  return req.server.deps.db.tenant({ schoolId: a.schoolId, userId: a.userId }, fn);
}

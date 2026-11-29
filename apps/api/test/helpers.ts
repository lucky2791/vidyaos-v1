import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { Db, createSql } from '../src/core/db.js';
import { createWorker } from '../src/jobs/worker.js';
import { testConfig } from './env.js';

export const PASSWORD = 'Demo@123';
export const config = testConfig();
let app: FastifyInstance | null = null;

export async function getApp() {
  if (!app) {
    app = await buildApp(config, { logger: false });
    await app.ready();
  }
  return app;
}

export async function closeApp() {
  await app?.close();
  app = null;
}

/** A DB connection as the owner (bypasses RLS) for assertions and fixtures. */
export const ownerDb = () => new Db(createSql(config.DATABASE_URL, 2));

export function worker(a: FastifyInstance) {
  const silent = { info: () => {}, error: () => {} };
  return createWorker(a.deps.db, config, silent);
}

export interface Res<T = any> { status: number; body: T; headers: Record<string, any>; raw: string }

export async function call<T = any>(token: string | null, method: string, url: string, payload?: unknown): Promise<Res<T>> {
  const a = await getApp();
  const r = await a.inject({
    method: method as any, url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(payload !== undefined ? { 'content-type': 'application/json' } : {}) },
    payload: payload !== undefined ? JSON.stringify(payload) : undefined,
  });
  let body: any = null;
  try { body = r.json(); } catch { body = null; }
  return { status: r.statusCode, body, headers: r.headers, raw: r.body };
}

export async function login(identifier: string, password = PASSWORD, schoolId?: string): Promise<string> {
  const r = await call(null, 'POST', '/api/auth/login', { identifier, password, schoolId });
  if (r.status !== 200 || !r.body.accessToken) throw new Error(`login failed for ${identifier}: ${r.status} ${r.raw}`);
  return r.body.accessToken;
}

/** Parent login (password) for one of the demo parent's two schools. OTP itself is covered in auth.test.ts. */
export async function parentLogin(phone = '9876500001', school: 'Kashi' | 'Gomti' = 'Kashi') {
  const first = await call(null, 'POST', '/api/auth/login', { identifier: phone, password: PASSWORD });
  if (first.body.accessToken) return first.body.accessToken as string;
  const profile = first.body.profiles.find((p: any) => p.schoolName.startsWith(school));
  return login(phone, PASSWORD, profile.schoolId);
}

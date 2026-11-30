/** Regression tests for the defects found in the audit of 30 November 2026 (docs/QA_AUDIT.md). */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { call, closeApp, config, getApp, login, PASSWORD } from './helpers.js';

afterAll(closeApp);
const nowhere = '11111111-1111-4111-8111-111111111111';

describe('the server that serves the web app (C1)', () => {
  it('answers the pages, the service worker and the scripts, with the right caching', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'web-'));
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>app</title>');
    writeFileSync(path.join(dir, 'sw.js'), '// sw');
    writeFileSync(path.join(dir, 'manifest.webmanifest'), '{}');
    writeFileSync(path.join(dir, 'assets', 'main-abc.js'), 'export {}');
    const app = await buildApp({ ...config, NODE_ENV: 'production', SERVE_WEB_DIST: dir }, { logger: false });
    await app.ready();
    for (const [url, cache] of [['/', 'no-cache'], ['/login', 'no-cache'], ['/sw.js', 'no-cache'], ['/manifest.webmanifest', 'no-cache'], ['/assets/main-abc.js', 'immutable']] as const) {
      const r = await app.inject({ method: 'GET', url });
      expect([url, r.statusCode]).toEqual([url, 200]);
      expect(String(r.headers['cache-control'])).toContain(cache);
    }
    await app.close();
  });
});

describe('input the database cannot take (M1, L1, L6, L7)', () => {
  it('is refused with 400, never a server error', async () => {
    const admin = await login('admin@kvp.school');
    const section = (await call(admin, 'GET', '/api/classes')).body[0].sections[0].id;
    const student = { admissionNo: 'AUDIT-1', firstName: 'Audit', gender: 'M', sectionId: section };
    const bad: [string, string, unknown?][] = [
      ['POST', '/api/holidays', { date: '2026-02-31', name: 'No such day' }],
      ['GET', '/api/reports/day-book?from=2026-13-01&to=2026-13-40'],
      ['GET', `/api/attendance/students/${nowhere}?month=2026-13`],
      ['POST', '/api/holidays', { date: '2031-03-03', name: 'a\u0000b' }],
      ['POST', '/api/students', { ...student, firstName: '   ' }],
      ['POST', '/api/classes', { name: '   ', grade: 3 }],
      ['POST', '/api/students', { ...student, dob: '2090-01-01' }],
    ];
    for (const [method, url, body] of bad) expect([url, (await call(admin, method, url, body)).status]).toEqual([url, 400]);
    expect((await call(admin, 'GET', '/api/students?pageSize=1')).headers['cache-control']).toBe('no-store'); // L8
  });

  it('deleting what is not there says so (L5)', async () => {
    const admin = await login('admin@kvp.school');
    for (const url of [`/api/holidays/${nowhere}`, `/api/sections/${nowhere}`, `/api/transport/riders/${nowhere}`]) {
      expect([url, (await call(admin, 'DELETE', url)).status]).toEqual([url, 404]);
    }
  });
});

describe('passwords and sessions (L4)', () => {
  it('refuses an easy password, and changing it signs every device out', async () => {
    const app = await getApp();
    const signIn = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'accounts@kvp.school', password: PASSWORD } });
    const cookie = signIn.cookies.find((c) => c.name === 'vos_rt')!.value;
    const token = signIn.json().accessToken as string;
    for (const weak of ['password', '12345678', 'aaaaaaaa']) expect((await call(token, 'POST', '/api/auth/password', { current: PASSWORD, next: weak })).status).toBe(400);
    expect((await call(token, 'POST', '/api/auth/password', { current: PASSWORD, next: 'Audit@Change1' })).status).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/auth/refresh', cookies: { vos_rt: cookie } })).statusCode).toBe(401);
    expect((await call(token, 'POST', '/api/auth/password', { current: 'Audit@Change1', next: PASSWORD })).status).toBe(200);
  });
});

describe('one-time codes (H2, L3)', () => {
  const ask = (phone: string) => call(null, 'POST', '/api/auth/otp/request', { phone });

  it('stops guessing after 15 wrong codes, however many codes are asked for', async () => {
    const phone = '9000000111';
    let wrong = 0;
    for (let code = 0; code < 3; code++) {
      expect((await ask(phone)).status).toBe(200);
      for (let i = 0; i < 5; i++) if ((await call(null, 'POST', '/api/auth/otp/verify', { phone, code: '000000' })).status === 401) wrong++;
    }
    expect(wrong).toBe(15);
    const after = await call(null, 'POST', '/api/auth/otp/verify', { phone, code: '000000' });
    expect(after.status).toBe(429);
    expect(after.body.error.message).toContain('Too many wrong codes today');
    expect((await ask(phone)).status).toBe(429);
  });

  it('limits a number with no account like any other', async () => {
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await ask('9000000222')).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});

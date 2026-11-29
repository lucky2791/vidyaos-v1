import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { call, closeApp, config, getApp, login } from './helpers.js';

beforeAll(async () => { await getApp(); });
afterAll(async () => { await closeApp(); });

const lead = { name: 'Asha Verma', role: 'Principal', school: 'Test Vidyalaya', city: 'Lucknow', phone: '9876512345', utmSource: 'newsletter', landingPage: '/pricing' };

describe('website enquiries', () => {
  it('keeps a demo request once, and only platform admins see it', async () => {
    expect((await call(null, 'POST', '/api/public/leads', lead)).status).toBe(201);
    expect((await call(null, 'POST', '/api/public/leads', lead)).status).toBe(201);
    expect((await call(null, 'POST', '/api/public/leads', { ...lead, phone: '12345' })).status).toBe(400);
    expect((await call(null, 'GET', '/api/platform/leads')).status).toBe(401);
    expect((await call(await login('admin@kvp.school'), 'GET', '/api/platform/leads')).status).toBe(403);

    const platform = await login('admin@ethersoftex.org');
    const list = await call(platform, 'GET', '/api/platform/leads');
    const mine = list.body.filter((l: any) => l.school === lead.school);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ status: 'new', utmSource: 'newsletter', landingPage: '/pricing' });

    expect((await call(platform, 'PATCH', `/api/platform/leads/${mine[0].id}`, { status: 'qualified' })).status).toBe(200);
    const view = (await call(platform, 'GET', '/api/platform/website')).body;
    expect(view.totals.qualified).toBeGreaterThanOrEqual(1);
    expect(view.sources.find((s: any) => s.source === 'newsletter').leads).toBe(1);
    expect(view.audit).toBeNull();

    expect((await call(platform, 'DELETE', `/api/platform/leads/${mine[0].id}`)).status).toBe(200);
    expect((await call(platform, 'DELETE', `/api/platform/leads/${mine[0].id}`)).status).toBe(404);
  });

  it('shows the latest SEO report when a folder is set', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'seo-'));
    await writeFile(path.join(dir, 'seo-audit.json'), JSON.stringify({ summary: { pages: 3, errors: 1, warnings: 0 }, issues: [{ severity: 'error', page: '/x', rule: 'broken link or page' }] }));
    const app = await buildApp({ ...config, SEO_REPORT_DIR: dir }, { logger: false });
    await app.ready();
    const token = await login('admin@ethersoftex.org');
    const r = await app.inject({ method: 'GET', url: '/api/platform/website', headers: { authorization: `Bearer ${token}` } });
    expect(r.json().audit.issues).toEqual([{ severity: 'error', rule: 'broken link or page', pages: 1, example: '/x' }]);
    await app.close();
  });
});

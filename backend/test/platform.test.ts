import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, parentLogin, worker } from './helpers.js';

describe('platform console', () => {
  let platform: string, admin: string, parent: string, school: any;
  const get = (url: string) => call(platform, 'GET', url);

  beforeAll(async () => {
    platform = await login('admin@ethersoftex.org');
    admin = await login('admin@kvp.school');
    parent = await parentLogin();
    school = (await get('/api/platform/schools')).body.find((s: any) => s.code === 'GVC-LKO');
  });
  afterAll(closeApp);

  it('is closed to school staff and parents, every route', async () => {
    const routes: [string, string, unknown?][] = [
      ['GET', '/api/platform/overview'], ['GET', `/api/platform/schools/${school.id}`], ['GET', '/api/platform/admins'], ['GET', '/api/platform/billing'],
      ['GET', '/api/platform/audit'], ['POST', '/api/platform/admins', { name: 'X Y', email: 'x@y.in' }],
      ['GET', '/api/platform/plans'], ['GET', '/api/platform/signups'], ['PUT', '/api/platform/gst', { percent: 18 }],
      ['POST', '/api/platform/plans', { key: 'x1', name: 'X1', pricePaise: 1 }],
      ['POST', '/api/platform/announcements', { title: 'Hello', body: 'World', audience: 'staff' }],
    ];
    for (const [method, url, body] of routes) {
      for (const token of [admin, parent]) expect((await call(token, method, url, body)).status, `${method} ${url}`).toBe(403);
      expect((await call(null, method, url, body)).status).toBe(401);
    }
  });

  it('shows totals and one school without any pupil or parent details', async () => {
    const overview = (await get('/api/platform/overview')).body;
    // Other test files may have onboarded schools of their own.
    expect(overview.totals.schools).toBeGreaterThanOrEqual(2);
    expect(overview.totals.activeSchools).toBeGreaterThanOrEqual(2);
    expect(overview.totals.students).toBeGreaterThan(600);
    expect(overview.collections).toHaveLength(6);
    const detail = await get(`/api/platform/schools/${school.id}`);
    expect(detail.body.usage.students).toBeGreaterThan(50);
    expect(detail.body.admins.map((a: any) => a.email)).toEqual(['admin@gvc.school']);
    expect(detail.raw).not.toContain('Ishaan');
    expect((await get('/api/platform/schools/00000000-0000-0000-0000-000000000000')).status).toBe(404);
    const body = { name: 'Gomti Valley Convent School', board: 'ICSE', city: 'Lucknow', state: 'Uttar Pradesh', email: '' };
    expect((await call(platform, 'PUT', `/api/platform/schools/${school.id}`, body)).status).toBe(200);
    expect((await get(`/api/platform/schools/${school.id}`)).body.board).toBe('ICSE');
  });

  it('manages school administrators, keeping at least one', async () => {
    const base = `/api/platform/schools/${school.id}/admins`;
    const [only] = (await get(`/api/platform/schools/${school.id}`)).body.admins;
    expect((await call(platform, 'PATCH', `${base}/${only.id}`, { status: 'disabled' })).status).toBe(400);
    const added = await call(platform, 'POST', base, { name: 'Second Admin', email: 'second@gvc.school' });
    expect(added.status).toBe(201);
    expect((await call(platform, 'POST', base, { name: 'Again', email: 'second@gvc.school' })).status).toBe(409);
    expect((await login('second@gvc.school', added.body.tempPassword)).length).toBeGreaterThan(20);
    const reset = await call(platform, 'POST', `${base}/${added.body.id}/reset-password`);
    await expect(login('second@gvc.school', added.body.tempPassword)).rejects.toThrow();
    expect(await login('second@gvc.school', reset.body.tempPassword)).toBeTruthy();
    expect((await call(platform, 'PATCH', `${base}/${added.body.id}`, { status: 'disabled' })).status).toBe(200);
    await expect(login('second@gvc.school', reset.body.tempPassword)).rejects.toThrow();
    // A teacher, or someone from another school, cannot be reached through these routes.
    const teacherId = (await call(await login('teacher@kvp.school'), 'GET', '/api/auth/me')).body.user.id;
    expect((await call(platform, 'POST', `${base}/${teacherId}/reset-password`)).status).toBe(404);
  });

  it('manages platform administrators but never your own account', async () => {
    const mine = (await get('/api/platform/admins')).body.find((a: any) => a.me);
    expect((await call(platform, 'PATCH', `/api/platform/admins/${mine.id}`, { status: 'disabled' })).status).toBe(400);
    const added = await call(platform, 'POST', '/api/platform/admins', { name: 'Ops Person', email: 'ops@ethersoftex.org' });
    expect(added.status).toBe(201);
    const token = await login('ops@ethersoftex.org', added.body.tempPassword);
    expect((await call(token, 'GET', '/api/platform/overview')).status).toBe(200);
    expect((await call(platform, 'PATCH', `/api/platform/admins/${added.body.id}`, { status: 'disabled' })).status).toBe(200);
    expect((await call(token, 'GET', '/api/platform/overview')).status).toBe(401);
  });

  it('gives each platform role only its own areas', async () => {
    const add = async (role: string) => {
      const email = `${role}.team@ethersoftex.org`;
      const r = await call(platform, 'POST', '/api/platform/admins', { name: `${role} person`, email, role });
      expect(r.status).toBe(201);
      return { id: r.body.id as string, token: await login(email, r.body.tempPassword) };
    };
    const status = async (token: string, method: string, url: string, body?: unknown) => (await call(token, method, url, body)).status;
    const may: Record<string, string[]> = {
      support: ['schools', 'audit', 'health'], sales: ['schools', 'leads'], accounts: ['schools', 'billing', 'audit'],
      technical: ['schools', 'audit', 'health', 'integrations'], viewer: ['schools', 'billing', 'leads', 'audit', 'health'],
    };
    for (const [role, open] of Object.entries(may)) {
      const { token } = await add(role);
      for (const area of ['schools', 'billing', 'leads', 'audit', 'health', 'integrations', 'admins']) {
        expect([role, area, await status(token, 'GET', `/api/platform/${area}`)]).toEqual([role, area, open.includes(area) ? 200 : 403]);
      }
      // Nobody but a Super Admin can add administrators or change a role.
      expect(await status(token, 'POST', '/api/platform/admins', { name: 'X Y', email: 'x@y.in', role: 'owner' })).toBe(403);
    }

    const second = await call(platform, 'POST', '/api/platform/admins', { name: 'Second Seller', email: 'sales2.team@ethersoftex.org', role: 'sales' });
    const id = second.body.id as string;
    const token = await login('sales2.team@ethersoftex.org', second.body.tempPassword);
    expect(await status(token, 'PATCH', `/api/platform/schools/${school.id}`, { status: 'suspended' })).toBe(403);
    expect((await call(token, 'GET', '/api/auth/me')).body.permissions).toContain('platform.website.manage');
    expect((await call(platform, 'PUT', `/api/platform/admins/${id}/role`, { role: 'accounts' })).status).toBe(200);
    expect(await status(token, 'GET', '/api/platform/billing')).toBe(200);
    expect(await status(token, 'GET', '/api/platform/leads')).toBe(403);
  });

  it('lets a Super Admin correct administrator details', async () => {
    const added = await call(platform, 'POST', '/api/platform/admins', { name: 'Old Name', email: 'rename@ethersoftex.org' });
    const url = `/api/platform/admins/${added.body.id}`;
    expect((await call(platform, 'PUT', url, { name: 'New Name', email: 'admin@ethersoftex.org' })).status).toBe(409);
    expect((await call(platform, 'PUT', url, { name: 'New Name', email: 'Renamed@ethersoftex.org', phone: '98765 00011' })).status).toBe(200);
    const row = (await get('/api/platform/admins')).body.find((a: any) => a.id === added.body.id);
    expect(row).toMatchObject({ name: 'New Name', email: 'renamed@ethersoftex.org', phone: '+919876500011' });
    const token = await login('renamed@ethersoftex.org', added.body.tempPassword);
    expect((await call(token, 'PUT', url, { name: 'Self Change', email: 'renamed@ethersoftex.org' })).status).toBe(403);
  });

  it('estimates yearly amounts from the plan prices', async () => {
    expect((await get('/api/platform/billing')).body.totalPaise).toBe(0);
    const plans = (await get('/api/platform/plans')).body.plans;
    const standard = plans.find((p: any) => p.key === 'standard');
    expect((await call(platform, 'PUT', '/api/platform/plans/standard', { ...standard, pricePaise: 30000 })).status).toBe(200);
    const bill = (await get('/api/platform/billing')).body;
    const row = bill.schools.find((s: any) => s.code === 'GVC-LKO');
    expect(row.yearlyPaise).toBe(row.students * 30000);
    expect(bill.totalPaise).toBe(bill.schools.reduce((n: number, s: any) => n + s.yearlyPaise, 0));
    await call(platform, 'PUT', '/api/platform/plans/standard', standard);
  });

  it('announces to staff of chosen schools only, and records it', async () => {
    const sent = await call(platform, 'POST', '/api/platform/announcements', { title: 'Maintenance on Sunday', body: 'The app is down for an hour.', audience: 'admins', schoolIds: [school.id] });
    expect(sent.body).toEqual({ schools: 1, people: 1 });
    const w = worker(await getApp());
    while ((await w.tick()) > 0);
    const seen = async (token: string) => (await call(token, 'GET', '/api/notifications')).raw.includes('Maintenance on Sunday');
    expect(await seen(await login('admin@gvc.school'))).toBe(true);
    expect(await seen(admin)).toBe(false);
    expect(await seen(parent)).toBe(false);

    const log = await get('/api/platform/audit?action=platform.announcement');
    expect(log.body.items[0].meta).toMatchObject({ title: 'Maintenance on Sunday', people: 1 });
    // Details of what happens inside schools stay inside them.
    const all = (await get('/api/platform/audit?pageSize=200')).body.items;
    expect(all.filter((i: any) => !i.action.startsWith('platform.') && Object.keys(i.meta).length)).toEqual([]);
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, todayIn } from '../src/core/util.js';
import { call, closeApp, login, parentLogin } from './helpers.js';

describe('pickup passes', () => {
  let admin: string, accountant: string, parent: string, other: string, child: any, url: string, pass: any;
  const today = todayIn('Asia/Kolkata');
  const body = { personName: 'Ramesh Maurya', relation: 'Uncle', phone: '9876500099', validOn: today };

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    accountant = await login('accounts@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    url = `/api/parent/children/${child.id}/pickup-passes`;
  });
  afterAll(closeApp);

  it('creates a pass with a 6-digit code, with date and daily limits', async () => {
    expect((await call(parent, 'POST', url, { ...body, validOn: addDays(today, -1) })).status).toBe(400);
    expect((await call(parent, 'POST', url, { ...body, validOn: addDays(today, 8) })).status).toBe(400);
    const made = await call(parent, 'POST', url, body);
    expect(made.status).toBe(201);
    pass = made.body;
    expect(pass.code).toMatch(/^\d{6}$/);
    expect((await call(parent, 'POST', url, body)).status).toBe(201);
    expect((await call(parent, 'POST', url, body)).status).toBe(201);
    expect((await call(parent, 'POST', url, body)).status).toBe(409);
  });

  it('lets only school staff of the same school verify it', async () => {
    const lookup = `/api/pickup/lookup?code=${pass.code}`;
    expect((await call(accountant, 'GET', lookup)).status).toBe(403);
    expect((await call(parent, 'GET', lookup)).status).toBe(403);
    expect((await call(other, 'GET', lookup)).status).toBe(404);
    expect((await call(other, 'POST', `/api/pickup/${pass.id}/confirm`)).status).toBe(409);
    const found = await call(admin, 'GET', lookup);
    expect(found.body).toMatchObject({ personName: 'Ramesh Maurya', usedAt: null });
  });

  it('can be used only once, and a cancelled pass cannot be used', async () => {
    expect((await call(admin, 'POST', `/api/pickup/${pass.id}/confirm`)).status).toBe(200);
    expect((await call(admin, 'POST', `/api/pickup/${pass.id}/confirm`)).status).toBe(409);
    expect((await call(parent, 'POST', `/api/parent/pickup-passes/${pass.id}/cancel`)).status).toBe(409);
    const second = (await call(parent, 'GET', url)).body.find((p: any) => !p.usedAt);
    expect((await call(parent, 'POST', `/api/parent/pickup-passes/${second.id}/cancel`)).status).toBe(200);
    expect((await call(admin, 'GET', `/api/pickup/lookup?code=${second.code}`)).status).toBe(404);
    expect((await call(admin, 'POST', `/api/pickup/${second.id}/confirm`)).status).toBe(409);
  });
});

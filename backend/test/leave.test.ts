import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, parentLogin, worker } from './helpers.js';

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

describe('leave requests', () => {
  let admin: string, teacher: string, accountant: string, parent: string, other: string, child: any, url: string;
  const body = { fromDate: inDays(3), toDate: inDays(4), reason: 'Family wedding' };
  const drain = async () => { const w = worker(await getApp()); while ((await w.tick()) > 0); };

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    accountant = await login('accounts@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    url = `/api/parent/children/${child.id}/leaves`;
  });
  afterAll(closeApp);

  it('validates dates and blocks overlaps', async () => {
    expect((await call(parent, 'POST', url, { ...body, fromDate: inDays(-3) })).status).toBe(400);
    expect((await call(parent, 'POST', url, { ...body, toDate: inDays(2) })).status).toBe(400);
    expect((await call(parent, 'POST', url, { ...body, toDate: inDays(60) })).status).toBe(400);
    expect((await call(parent, 'POST', url, body)).status).toBe(201);
    expect((await call(parent, 'POST', url, body)).status).toBe(409);
  });

  it('only lets the right people see and decide', async () => {
    const row = (await call(parent, 'GET', url)).body[0];
    const decide = `/api/leaves/${row.id}/decide`;
    expect((await call(accountant, 'GET', '/api/leaves')).status).toBe(403);
    expect((await call(parent, 'POST', decide, { decision: 'approved' })).status).toBe(403);
    expect((await call(other, 'POST', decide, { decision: 'approved' })).status).toBe(404);
    // The demo teacher is class teacher of a different section.
    expect((await call(teacher, 'GET', '/api/leaves')).body.items.some((l: any) => l.id === row.id)).toBe(false);
    expect((await call(teacher, 'POST', decide, { decision: 'approved' })).status).toBe(404);
    expect((await call(other, 'GET', '/api/leaves')).body.items).toEqual([]);
  });

  it('approves once, tells the parent and flags the attendance roster', async () => {
    const row = (await call(admin, 'GET', '/api/leaves?status=pending')).body.items.find((l: any) => l.studentId === child.id);
    const ok = await call(admin, 'POST', `/api/leaves/${row.id}/decide`, { decision: 'approved', note: 'Enjoy' });
    expect(ok.status).toBe(200);
    expect((await call(admin, 'POST', `/api/leaves/${row.id}/decide`, { decision: 'rejected' })).status).toBe(409);
    expect((await call(parent, 'POST', `/api/parent/leaves/${row.id}/cancel`)).status).toBe(409);
    await drain();
    expect(JSON.stringify((await call(parent, 'GET', '/api/notifications')).body)).toContain('Leave approved');
    const sectionId = (await call(admin, 'GET', `/api/students/${child.id}`)).body.sectionId;
    const roster = await call(admin, 'GET', `/api/attendance/roster?sectionId=${sectionId}&date=${body.fromDate}`);
    expect(roster.body.students.find((s: any) => s.id === child.id).leaveReason).toBe('Family wedding');
  });

  it('lets the parent cancel a pending request', async () => {
    const made = await call(parent, 'POST', url, { fromDate: inDays(10), toDate: inDays(10), reason: 'Doctor visit' });
    expect((await call(parent, 'POST', `/api/parent/leaves/${made.body.id}/cancel`)).status).toBe(200);
    expect((await call(parent, 'GET', url)).body.find((l: any) => l.id === made.body.id).status).toBe('cancelled');
  });
});

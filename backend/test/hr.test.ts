import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, parentLogin } from './helpers.js';

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

describe('staff attendance and leave', () => {
  let admin: string, teacher: string, parent: string, other: string, leaveId: string, teacherId: string;
  const body = { kind: 'casual', fromDate: inDays(4), toDate: inDays(5), reason: 'Personal work' };

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
  });
  afterAll(closeApp);

  it('validates a request and blocks overlaps', async () => {
    expect((await call(parent, 'POST', '/api/hr/leaves', body)).status).toBe(403);
    expect((await call(teacher, 'POST', '/api/hr/leaves', { ...body, fromDate: inDays(-3) })).status).toBe(400);
    const made = await call(teacher, 'POST', '/api/hr/leaves', body);
    expect(made.status).toBe(201);
    leaveId = made.body.id;
    teacherId = made.body.userId;
    expect((await call(teacher, 'POST', '/api/hr/leaves', body)).status).toBe(409);
  });

  it('lets only an HR manager of the same school decide, never their own', async () => {
    const url = `/api/hr/leaves/${leaveId}/decide`;
    expect((await call(teacher, 'POST', url, { decision: 'approved' })).status).toBe(403);
    expect((await call(other, 'POST', url, { decision: 'approved' })).status).toBe(404);
    expect((await call(admin, 'POST', url, { decision: 'approved' })).status).toBe(200);
    expect((await call(admin, 'POST', url, { decision: 'rejected' })).status).toBe(409);
    const own = await call(admin, 'POST', '/api/hr/leaves', body);
    expect((await call(admin, 'POST', `/api/hr/leaves/${own.body.id}/decide`, { decision: 'approved' })).status).toBe(403);
    expect((await call(teacher, 'GET', '/api/hr/me')).body.leaves[0].status).toBe('approved');
  });

  it('marks staff attendance and shows who is on leave', async () => {
    const sheet = await call(admin, 'GET', `/api/hr/attendance?date=${body.fromDate}`);
    expect(sheet.body.staff.find((s: any) => s.id === teacherId).onLeave).toBe(true);
    const save = (token: string, date: string) => call(token, 'PUT', '/api/hr/attendance', { date, entries: [{ userId: teacherId, status: 'P' }] });
    expect((await save(teacher, inDays(-1))).status).toBe(403);
    expect((await save(admin, inDays(3))).status).toBe(400);
    expect((await save(other, inDays(-1))).status).toBe(400);
    expect((await save(admin, inDays(-1))).status).toBe(200);
    const read = await call(admin, 'GET', `/api/hr/attendance?date=${inDays(-1)}`);
    expect(read.body.staff.find((s: any) => s.id === teacherId).status).toBe('P');
  });
});

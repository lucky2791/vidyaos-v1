import { afterAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login } from './helpers.js';

afterAll(closeApp);

describe('multi-tenant isolation (row-level security)', () => {
  it('a school admin only sees their own school', async () => {
    const kvp = await login('admin@kvp.school');
    const gvc = await login('admin@gvc.school');
    const a = await call(kvp, 'GET', '/api/students?pageSize=1');
    const b = await call(gvc, 'GET', '/api/students?pageSize=1');
    expect(a.body.total).toBeGreaterThan(400);
    expect(b.body.total).toBeLessThan(200);
    const kvpStudent = a.body.items[0].id;
    expect((await call(gvc, 'GET', `/api/students/${kvpStudent}`)).status).toBe(404);
  });

  it('the database itself returns nothing when no school is set', async () => {
    const app = await getApp();
    const rows = await app.deps.db.tenant({ schoolId: null, userId: null }, (tx) => tx`select count(*)::int as n from students`);
    expect(rows[0].n).toBe(0);
  });

  it('a write for another school is refused by the database', async () => {
    const app = await getApp();
    const [kvp] = await app.deps.db.system((tx) => tx`select id from schools where code = 'KVP-VNS'`);
    const [gvc] = await app.deps.db.system((tx) => tx`select id from schools where code = 'GVC-LKO'`);
    await expect(app.deps.db.tenant({ schoolId: gvc.id, userId: null }, (tx) =>
      tx`insert into holidays (school_id, date, name) values (${kvp.id}, '2030-01-01', 'Cross-tenant')`)).rejects.toThrow(/row-level security/);
  });

  it('the audit log is append-only for the app role', async () => {
    const app = await getApp();
    await expect(app.deps.db.system((tx) => tx`delete from audit_log`)).rejects.toThrow(/permission denied/);
  });

  it('platform admin sees all schools and can onboard a new one', async () => {
    const t = await login('admin@ethersoftex.org');
    const list = await call(t, 'GET', '/api/platform/schools');
    expect(list.body.map((s: any) => s.code).sort()).toEqual(['GVC-LKO', 'KVP-VNS']);
    const created = await call(t, 'POST', '/api/platform/schools', {
      name: 'Test Public School', code: 'TPS-01', city: 'Prayagraj', plan: 'trial',
      admin: { name: 'Test Admin', email: 'admin@tps.test', password: 'Secret@123' },
      academicYear: { name: '2026-27', startsOn: '2026-04-01', endsOn: '2027-03-31' },
    });
    expect(created.status).toBe(201);
    const adminToken = await login('admin@tps.test', 'Secret@123');
    const me = await call(adminToken, 'GET', '/api/auth/me');
    expect(me.body.school.code).toBe('TPS-01');
    expect((await call(adminToken, 'GET', '/api/students')).body.total).toBe(0);
    const school = list.body.find((s: any) => s.code === 'GVC-LKO');
    expect((await call(t, 'PATCH', `/api/platform/schools/${created.body.schoolId}`, { status: 'suspended' })).status).toBe(200);
    expect((await call(adminToken, 'GET', '/api/auth/me')).status).toBe(403);
    expect(school).toBeTruthy();
  });

  it('school users cannot reach the platform console', async () => {
    const t = await login('admin@kvp.school');
    expect((await call(t, 'GET', '/api/platform/schools')).status).toBe(403);
  });
});

import { afterAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, parentLogin } from './helpers.js';

afterAll(closeApp);

describe('role-based permissions', () => {
  it('teacher can read students but not create them or see fees', async () => {
    const t = await login('teacher@kvp.school');
    expect((await call(t, 'GET', '/api/students?pageSize=1')).status).toBe(200);
    expect((await call(t, 'GET', '/api/fees/invoices')).status).toBe(403);
    const sec = (await call(t, 'GET', '/api/auth/me')).body.sections[0];
    const r = await call(t, 'POST', '/api/students', { admissionNo: 'X-1', firstName: 'No', gender: 'M', sectionId: sec.id });
    expect(r.status).toBe(403);
  });

  it('accountant can collect fees but not change settings', async () => {
    const a = await login('accounts@kvp.school');
    expect((await call(a, 'GET', '/api/fees/invoices?pageSize=1')).status).toBe(200);
    expect((await call(a, 'PUT', '/api/settings', { values: { 'fees.grace_days': 3 } })).status).toBe(403);
  });

  it('parent cannot use staff endpoints and only sees own children', async () => {
    const p = await parentLogin();
    expect((await call(p, 'GET', '/api/students')).status).toBe(403);
    expect((await call(p, 'GET', '/api/dashboard')).status).toBe(403);
    const home = await call(p, 'GET', '/api/parent/home');
    expect(home.body.children.map((c: any) => c.firstName).sort()).toEqual(['Aarav', 'Ananya']);
    const admin = await login('admin@kvp.school');
    const otherInvoice = (await call(admin, 'GET', '/api/fees/invoices?pageSize=1&q=Class&status=paid')).body.items
      .concat((await call(admin, 'GET', '/api/fees/invoices?pageSize=5&status=paid')).body.items)
      .find((i: any) => i.lastName !== 'Maurya');
    expect((await call(p, 'GET', `/api/parent/children/${otherInvoice.studentId}/invoices`)).status).toBe(404);
    expect((await call(p, 'GET', `/api/fees/invoices/${otherInvoice.id}`)).status).toBe(404);
  });

  it('role changes take effect immediately (permissions are read per request)', async () => {
    const admin = await login('admin@kvp.school');
    const roles = (await call(admin, 'GET', '/api/roles')).body;
    const teacher = roles.find((r: any) => r.key === 'teacher');
    const t = await login('teacher@kvp.school');
    expect((await call(t, 'GET', '/api/fees/invoices?pageSize=1')).status).toBe(403);
    await call(admin, 'PUT', `/api/roles/${teacher.id}`, { name: teacher.name, permissions: [...teacher.permissions, 'fees.read'] });
    expect((await call(t, 'GET', '/api/fees/invoices?pageSize=1')).status).toBe(200);
    await call(admin, 'PUT', `/api/roles/${teacher.id}`, { name: teacher.name, permissions: teacher.permissions });
    expect((await call(t, 'GET', '/api/fees/invoices?pageSize=1')).status).toBe(403);
  });

  it('protects against locking everyone out of role management', async () => {
    const admin = await login('admin@kvp.school');
    const sa = (await call(admin, 'GET', '/api/roles')).body.find((r: any) => r.key === 'school_admin');
    const r = await call(admin, 'PUT', `/api/roles/${sa.id}`, { name: sa.name, permissions: ['dashboard.read'] });
    expect(r.status).toBe(400);
  });

  it('custom roles can be created and deleted; system roles cannot be deleted', async () => {
    const admin = await login('admin@kvp.school');
    const c = await call(admin, 'POST', '/api/roles', { name: 'Transport Desk', permissions: ['students.read'] });
    expect(c.status).toBe(201);
    expect((await call(admin, 'DELETE', `/api/roles/${c.body.id}`)).status).toBe(200);
    const sys = (await call(admin, 'GET', '/api/roles')).body.find((r: any) => r.key === 'teacher');
    expect((await call(admin, 'DELETE', `/api/roles/${sys.id}`)).status).toBe(400);
  });

  it('staff management: add, temp password works, disable blocks sign-in', async () => {
    const admin = await login('admin@kvp.school');
    const roles = (await call(admin, 'GET', '/api/roles')).body;
    const add = await call(admin, 'POST', '/api/users', { name: 'New Teacher', email: 'new.teacher@kvp.school', roleId: roles.find((r: any) => r.key === 'teacher').id });
    expect(add.status).toBe(201);
    const t = await login('new.teacher@kvp.school', add.body.tempPassword);
    expect((await call(t, 'GET', '/api/auth/me')).body.role.key).toBe('teacher');
    await call(admin, 'PUT', `/api/users/${add.body.id}`, { name: 'New Teacher', email: 'new.teacher@kvp.school', roleId: add.body.roleId ?? roles.find((r: any) => r.key === 'teacher').id, status: 'disabled' });
    expect((await call(t, 'GET', '/api/auth/me')).status).toBe(401);
  });
});

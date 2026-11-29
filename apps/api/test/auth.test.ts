import { afterAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login } from './helpers.js';

afterAll(closeApp);

describe('auth', () => {
  it('signs in staff with email + password and returns /me with permissions', async () => {
    const token = await login('admin@kvp.school');
    const me = await call(token, 'GET', '/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.role.key).toBe('school_admin');
    expect(me.body.permissions).toContain('fees.write');
    expect(me.body.school.code).toBe('KVP-VNS');
  });

  it('rejects a wrong password with the same message as an unknown user', async () => {
    const a = await call(null, 'POST', '/api/auth/login', { identifier: 'admin@kvp.school', password: 'nope' });
    const b = await call(null, 'POST', '/api/auth/login', { identifier: 'ghost@kvp.school', password: 'nope' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it('OTP login: asks which school when the number is in two schools, then signs in', async () => {
    const req = await call(null, 'POST', '/api/auth/otp/request', { phone: '98765 00001' });
    expect(req.status).toBe(200);
    expect(req.body.devCode).toMatch(/^\d{6}$/);
    const choose = await call(null, 'POST', '/api/auth/otp/verify', { phone: '9876500001', code: req.body.devCode });
    expect(choose.body.needsProfile).toBe(true);
    expect(choose.body.profiles).toHaveLength(2);
    const gomti = choose.body.profiles.find((p: any) => p.schoolName.startsWith('Gomti'));
    const ok = await call(null, 'POST', '/api/auth/otp/verify', { phone: '9876500001', code: req.body.devCode, schoolId: gomti.schoolId });
    expect(ok.status).toBe(200);
    const me = await call(ok.body.accessToken, 'GET', '/api/auth/me');
    expect(me.body.role.key).toBe('parent');
    expect(me.body.school.code).toBe('GVC-LKO');
    expect(me.body.children).toHaveLength(1);
  });

  it('OTP: wrong code is rejected and an unknown number does not reveal itself', async () => {
    const unknown = await call(null, 'POST', '/api/auth/otp/request', { phone: '9000000009' });
    expect(unknown.status).toBe(200);
    expect(unknown.body.devCode).toBeUndefined();
    const req = await call(null, 'POST', '/api/auth/otp/request', { phone: '9876500001' });
    const bad = await call(null, 'POST', '/api/auth/otp/verify', { phone: '9876500001', code: req.body.devCode === '000000' ? '111111' : '000000' });
    expect(bad.status).toBe(401);
  });

  it('OTP: locks after 5 wrong attempts, even if the right code comes next', async () => {
    const app = await getApp();
    const [p] = await app.deps.db.system((tx) => tx`select u.phone from users u join roles r on r.id = u.role_id where r.key = 'parent' and u.phone <> '+919876500001' limit 1`);
    const req = await call(null, 'POST', '/api/auth/otp/request', { phone: p.phone });
    const wrong = req.body.devCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await call(null, 'POST', '/api/auth/otp/verify', { phone: p.phone, code: wrong })).status).toBe(401);
    expect((await call(null, 'POST', '/api/auth/otp/verify', { phone: p.phone, code: req.body.devCode })).status).toBe(429);
  });

  it('refresh token rotates, and reusing an old one ends every session', async () => {
    const app = await getApp();
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'accounts@kvp.school', password: 'Demo@123' } });
    const cookie = res.cookies.find((c) => c.name === 'vos_rt')!;
    expect(cookie.httpOnly).toBe(true);
    const r1 = await app.inject({ method: 'POST', url: '/api/auth/refresh', cookies: { vos_rt: cookie.value } });
    expect(r1.statusCode).toBe(200);
    const next = r1.cookies.find((c) => c.name === 'vos_rt')!;
    expect(next.value).not.toBe(cookie.value);
    const reuse = await app.inject({ method: 'POST', url: '/api/auth/refresh', cookies: { vos_rt: cookie.value } });
    expect(reuse.statusCode).toBe(401);
    const afterTheft = await app.inject({ method: 'POST', url: '/api/auth/refresh', cookies: { vos_rt: next.value } });
    expect(afterTheft.statusCode).toBe(401);
  });

  it('requires a token for protected routes', async () => {
    expect((await call(null, 'GET', '/api/students')).status).toBe(401);
    expect((await call('not-a-jwt', 'GET', '/api/students')).status).toBe(401);
  });

  it('validates input with field-level errors', async () => {
    const r = await call(null, 'POST', '/api/auth/login', { identifier: 'x' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION');
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { codeFor, matchStep, stepAt } from '../src/core/totp.js';
import { PASSWORD, call, closeApp, config, getApp, login, ownerDb } from './helpers.js';

const owner = ownerDb();
beforeAll(async () => { await getApp(); });
afterAll(async () => { await owner.close(); await closeApp(); });

describe('the database refuses rows that cross schools', () => {
  it('even when written by the owner, without the app', async () => {
    const [a, b] = await owner.sql<{ id: string }[]>`select id from schools order by name`;
    const [section] = await owner.sql<{ id: string }[]>`select id from sections where school_id = ${a!.id} limit 1`;
    const [teacher] = await owner.sql<{ id: string }[]>`select u.id from users u join roles r on r.id = u.role_id where u.school_id = ${b!.id} and r.key <> 'parent' limit 1`;
    const [role] = await owner.sql<{ id: string }[]>`select id from roles where school_id = ${b!.id} and key = 'teacher'`;
    await expect(owner.sql`update sections set class_teacher_id = ${teacher!.id} where id = ${section!.id}`).rejects.toMatchObject({ code: '23503' });
    await expect(owner.sql`update users set role_id = ${role!.id} where id = (select id from users where school_id = ${a!.id} limit 1)`).rejects.toMatchObject({ code: '23503' });
  });

  it('every reference between school tables has such a key', async () => {
    // A new table must add (school_id, column) references too; see migration 016.
    const missing = await owner.sql<{ ref: string }[]>`
      with tenant as (select table_name from information_schema.columns where table_schema = 'public' and column_name = 'school_id'),
      fk as (
        select co.conrelid, co.confrelid, a.attname as col, array_length(co.conkey, 1) as width,
          exists(select 1 from pg_attribute s where s.attrelid = co.conrelid and s.attname = 'school_id' and s.attnum = any(co.conkey)) as with_school,
          co.conkey
        from pg_constraint co join pg_attribute a on a.attrelid = co.conrelid and a.attnum = co.conkey[array_length(co.conkey, 1)]
        where co.contype = 'f' and co.conrelid::regclass::text in (select table_name from tenant) and co.confrelid::regclass::text in (select table_name from tenant))
      select f.conrelid::regclass::text || '.' || f.col as ref from fk f
      where f.width = 1 and f.col <> 'school_id' and not exists (
        select 1 from fk g where g.conrelid = f.conrelid and g.confrelid = f.confrelid and g.col = f.col and g.width = 2 and g.with_school)
      order by 1`;
    expect(missing.map((m) => m.ref)).toEqual(['audit_log.user_id']);
  });

  it('deleting still cascades as before', async () => {
    const [school] = await owner.sql<{ id: string }[]>`select id from schools order by name limit 1`;
    const [c] = await owner.sql<{ id: string }[]>`insert into classes (school_id, name, grade) values (${school!.id}, 'Temp', 1) returning id`;
    await owner.sql`insert into sections (school_id, class_id, name) values (${school!.id}, ${c!.id}, 'A')`;
    await owner.sql`delete from classes where id = ${c!.id}`;
    expect(await owner.sql`select 1 from sections where class_id = ${c!.id}`).toHaveLength(0);
  });
});

describe('authenticator codes', () => {
  // RFC 6238 test secret "12345678901234567890" in base32.
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  it('match the published examples and cannot be used twice', () => {
    expect(codeFor(secret, stepAt(59_000))).toBe('287082');
    expect(codeFor(secret, stepAt(1111111109_000))).toBe('081804');
    const step = matchStep(secret, '287082', null, 59_000)!;
    expect(step).toBe(1);
    expect(matchStep(secret, '287082', step, 59_000)).toBeNull();
    expect(matchStep(secret, '000000', null, 59_000)).toBeNull();
  });
});

describe('two-step sign-in', () => {
  const email = 'accounts@kvp.school';
  let secret = '';
  // Each code works once, so every use takes the next time step (the window allows one ahead).
  let step = stepAt() - 1;
  const next = () => codeFor(secret, (step = Math.max(step + 1, stepAt() - 1)));
  afterAll(async () => { await owner.sql`update users set totp_secret = null, totp_enabled_at = null, totp_last_step = null where email = ${email}`; });

  const first = () => call(null, 'POST', '/api/auth/login', { identifier: email, password: PASSWORD });

  it('is switched on with the password and a first code', async () => {
    const token = await login(email);
    expect((await call(token, 'POST', '/api/auth/two-step/setup', { password: 'wrong-password' })).status).toBe(400);
    const setup = await call(token, 'POST', '/api/auth/two-step/setup', { password: PASSWORD });
    expect(setup.status).toBe(200);
    secret = setup.body.secret;
    expect(setup.body.uri).toContain(`secret=${secret}`);
    // Not active until a code is confirmed.
    expect((await first()).body.accessToken).toBeTruthy();
    expect((await call(token, 'POST', '/api/auth/two-step/enable', { code: next() })).status).toBe(200);
    expect((await call(token, 'GET', '/api/auth/me')).body.user.twoStep).toBe(true);
    const [row] = await owner.sql<{ totpSecret: string }[]>`select totp_secret from users where email = ${email}`;
    expect(row!.totpSecret).not.toContain(secret);
  });

  it('then the password alone gives no access', async () => {
    const r = await first();
    expect(r.body).toMatchObject({ needsCode: true });
    expect(r.body.accessToken).toBeUndefined();
    expect((await call(r.body.codeToken, 'GET', '/api/auth/me')).status).toBe(401);
    expect((await call(null, 'POST', '/api/auth/two-step', { codeToken: r.body.codeToken, code: '000000' })).status).toBe(401);
    const code = next();
    const done = await call(null, 'POST', '/api/auth/two-step', { codeToken: r.body.codeToken, code });
    expect(done.status).toBe(200);
    expect(done.body.accessToken).toBeTruthy();
    // The same code again is refused.
    expect((await call(null, 'POST', '/api/auth/two-step', { codeToken: r.body.codeToken, code })).status).toBe(401);
  });

  it('is removed when an administrator resets the password (lost phone)', async () => {
    const admin = await login('admin@kvp.school');
    const [u] = await owner.sql<{ id: string }[]>`select id from users where email = ${email}`;
    const reset = await call(admin, 'POST', `/api/users/${u!.id}/reset-password`);
    expect((await call(null, 'POST', '/api/auth/login', { identifier: email, password: reset.body.tempPassword })).body.accessToken).toBeTruthy();
    await owner.sql`update users set password_hash = (select password_hash from users where email = 'admin@kvp.school') where id = ${u!.id}`;
  });

  it('can be required for platform administrators', async () => {
    const strict = await buildApp({ ...config, REQUIRE_PLATFORM_2FA: true }, { logger: false });
    await strict.ready();
    const token = await login('admin@ethersoftex.org');
    const send = (url: string) => strict.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
    expect((await send('/api/platform/schools')).json().error.code).toBe('TWO_STEP_REQUIRED');
    expect((await send('/api/auth/me')).statusCode).toBe(200);
    await strict.close();
  });
});

describe('forgot password', () => {
  const phone = '+919000011122';
  beforeAll(async () => {
    await owner.sql`update users set phone = ${phone} where email = 'principal@kvp.school'`;
    await owner.sql`delete from otp_codes`;
  });

  const otp = async (to: string) => (await call(null, 'POST', '/api/auth/otp/request', { phone: to })).body.devCode as string;

  it('sets a new password with a code sent to the mobile, once', async () => {
    const old = await login('principal@kvp.school');
    const code = await otp(phone);
    const r = await call(null, 'POST', '/api/auth/password/reset', { phone, code, next: 'NewPass@123' });
    expect(r.status).toBe(200);
    expect(r.body.accessToken).toBeTruthy();
    expect((await call(null, 'POST', '/api/auth/login', { identifier: 'principal@kvp.school', password: 'NewPass@123' })).status).toBe(200);
    expect((await call(null, 'POST', '/api/auth/login', { identifier: 'principal@kvp.school', password: PASSWORD })).status).toBe(401);
    expect((await call(null, 'POST', '/api/auth/password/reset', { phone, code, next: 'Another@123' })).status).toBe(401);
    expect(old).toBeTruthy();
    await owner.sql`update users set password_hash = (select password_hash from users where email = 'admin@kvp.school') where email = 'principal@kvp.school'`;
  });

  it('refuses a wrong code, and refuses platform administrators', async () => {
    await owner.sql`delete from otp_codes`;
    await owner.sql`update users set phone = '+919000011133' where email = 'admin@ethersoftex.org'`;
    const code = await otp('+919000011133');
    const wrong = code === '000000' ? '111111' : '000000';
    expect((await call(null, 'POST', '/api/auth/password/reset', { phone: '+919000011133', code: wrong, next: 'NewPass@123' })).status).toBe(401);
    expect((await call(null, 'POST', '/api/auth/password/reset', { phone: '+919000011133', code, next: 'NewPass@123' })).status).toBe(403);
    expect((await call(null, 'POST', '/api/auth/login', { identifier: 'admin@ethersoftex.org', password: PASSWORD })).status).toBe(200);
    await owner.sql`update users set phone = null where email = 'admin@ethersoftex.org'`;
  });
});

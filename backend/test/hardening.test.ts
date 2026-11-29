import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { assertSafeToErase } from '../src/core/dbguard.js';
import { toCsv } from '../src/core/util.js';
import { createWorker } from '../src/jobs/worker.js';
import { migrate } from '../src/scripts/migrate.js';
import { seed } from '../src/scripts/seed.js';
import { PASSWORD, call, closeApp, config, getApp, login, ownerDb, parentLogin } from './helpers.js';

// One test per way in that the security audit found. See docs/saas/SECURITY_AUDIT.md.

const owner = ownerDb();
let admin: string;
let kvp: string;
let other: string;

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  const schools = await owner.sql<{ id: string; name: string }[]>`select id, name from schools`;
  kvp = schools.find((s) => s.name.startsWith('Kashi'))!.id;
  other = schools.find((s) => s.name.startsWith('Gomti'))!.id;
});
afterAll(async () => {
  await owner.close();
  await closeApp();
});

/** Another copy of the API with some settings changed, sharing the test database. */
async function appWith(changes: Partial<Config>) {
  const app = await buildApp({ ...config, ...changes }, { logger: false });
  await app.ready();
  return app;
}

describe('C1: the test gateway cannot mark fees paid on a real server', () => {
  for (const [name, changes] of [['in production', { NODE_ENV: 'production', FEE_TEST_PAYMENTS: true }], ['unless switched on', { FEE_TEST_PAYMENTS: false }]] as const) {
    it(`is off ${name}`, async () => {
      const token = await parentLogin();
      const [inv] = await owner.sql<{ id: string }[]>`
        select i.id from invoices i join guardians g on g.student_id = i.student_id join users u on u.id = g.user_id
        where u.phone = '+919876500001' and u.school_id = ${kvp} and i.status in ('due', 'partial', 'overdue') limit 1`;
      // An order made while testing was allowed must not turn into money later.
      const before = await call(token, 'POST', '/api/payments/orders', { invoiceId: inv!.id });
      expect(before.status).toBe(200);

      const app = await appWith(changes as Partial<Config>);
      const send = (method: 'GET' | 'POST', url: string, payload?: object) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
      expect((await send('POST', '/api/payments/orders', { invoiceId: inv!.id })).statusCode).toBe(503);
      expect((await send('POST', `/api/payments/mock/${before.body.orderId}/complete`, { method: 'upi' })).statusCode).toBe(404);
      expect((await send('POST', '/api/payments/verify', { orderId: before.body.orderId, paymentId: 'pay_mock_upi_x', signature: 'x' })).statusCode).toBe(503);
      expect((await send('GET', '/api/parent/home')).json().onlinePayments).toBe(false);
      expect((await send('GET', '/api/auth/me')).json().settings['payments.online_enabled']).toBe(false);
      await app.close();
    });
  }
});

describe('C2: data is not erased on another computer', () => {
  const remote = 'postgres://owner:secret@db.example.com:5432/vidyaos';

  it('refuses reset and demo data there', async () => {
    await expect(migrate(remote, 'password1', { reset: true, log: false })).rejects.toThrow(/Refusing/);
    await expect(seed(remote, { log: false })).rejects.toThrow(/Refusing/);
  });

  it('allows this computer, or an explicit yes', () => {
    expect(() => assertSafeToErase('postgres://o@127.0.0.1:5432/x', 'reset', {})).not.toThrow();
    expect(() => assertSafeToErase('postgres://o@localhost/x', 'reset', {})).not.toThrow();
    expect(() => assertSafeToErase(remote, 'reset', { ALLOW_REMOTE_DATA_LOSS: 'yes' })).not.toThrow();
    expect(() => assertSafeToErase('not a url', 'reset', {})).toThrow();
  });
});

describe('H1: managing users does not lead to more access', () => {
  let clerk: string;
  let clerkId: string;
  let roleId: string;
  let adminUser: { id: string; name: string; email: string; roleId: string };

  beforeAll(async () => {
    const role = await call(admin, 'POST', '/api/roles', { name: 'Office clerk', permissions: ['users.read', 'users.write', 'roles.write'] });
    roleId = role.body.id;
    const made = await call(admin, 'POST', '/api/users', { name: 'Clerk One', email: 'clerk@kvp.school', roleId, password: 'Clerk@12345' });
    clerkId = made.body.id;
    clerk = await login('clerk@kvp.school', 'Clerk@12345');
    [adminUser] = await owner.sql<typeof adminUser[]>`select id, name, email, role_id from users where email = 'admin@kvp.school'` as any;
  });
  afterAll(async () => {
    await owner.sql`delete from users where school_id = ${kvp} and email in ('clerk@kvp.school', 'helper@kvp.school')`;
    await owner.sql`delete from roles where school_id = ${kvp} and name in ('Office clerk', 'Helper')`;
  });

  const body = (u: { name: string; email: string }, role: string) => ({ name: u.name, email: u.email, roleId: role, status: 'active' });

  it('cannot change own role', async () => {
    const r = await call(clerk, 'PUT', `/api/users/${clerkId}`, body({ name: 'Clerk One', email: 'clerk@kvp.school' }, adminUser.roleId));
    expect(r.status).toBe(400);
  });

  it('cannot create or promote someone above themselves', async () => {
    const r = await call(clerk, 'POST', '/api/users', { name: 'Helper', email: 'helper@kvp.school', roleId: adminUser.roleId });
    expect(r.status).toBe(403);
  });

  it('cannot edit or take over the school admin', async () => {
    expect((await call(clerk, 'PUT', `/api/users/${adminUser.id}`, body({ name: 'Taken', email: 'clerk2@kvp.school' }, adminUser.roleId))).status).toBe(403);
    expect((await call(clerk, 'POST', `/api/users/${adminUser.id}/reset-password`)).status).toBe(403);
  });

  it('cannot write extra permissions into a role', async () => {
    expect((await call(clerk, 'PUT', `/api/roles/${roleId}`, { name: 'Office clerk', permissions: ['users.read', 'users.write', 'roles.write', 'fees.write'] })).status).toBe(403);
    expect((await call(clerk, 'POST', '/api/roles', { name: 'Helper', permissions: ['audit.read'] })).status).toBe(403);
    expect((await call(clerk, 'PUT', `/api/roles/${adminUser.roleId}`, { name: 'School Admin', permissions: ['roles.write'] })).status).toBe(403);
  });

  it('can still do what is within their own access, and the admin can do all of it', async () => {
    expect((await call(clerk, 'POST', '/api/roles', { name: 'Helper', permissions: ['users.read'] })).status).toBe(201);
    expect((await call(clerk, 'PUT', `/api/users/${clerkId}`, body({ name: 'Clerk Renamed', email: 'clerk@kvp.school' }, roleId))).status).toBe(200);
    expect((await call(admin, 'POST', `/api/users/${clerkId}/reset-password`)).status).toBe(200);
  });
});

describe('H2: ids of another school are refused', () => {
  it('for roles, teachers and classes', async () => {
    const [role] = await owner.sql<{ id: string }[]>`select id from roles where school_id = ${other} and key = 'school_admin'`;
    const [teacher] = await owner.sql<{ id: string }[]>`select u.id from users u join roles r on r.id = u.role_id where u.school_id = ${other} and r.key <> 'parent' limit 1`;
    const [foreignClass] = await owner.sql<{ id: string }[]>`select id from classes where school_id = ${other} limit 1`;
    const [staff] = await owner.sql<{ id: string; name: string; email: string }[]>`select u.id, u.name, u.email from users u join roles r on r.id = u.role_id where u.school_id = ${kvp} and r.key = 'teacher' limit 1`;
    const [section] = await owner.sql<{ id: string; name: string; classId: string }[]>`select id, name, class_id from sections where school_id = ${kvp} limit 1`;
    const [head] = await owner.sql<{ id: string }[]>`select id from fee_heads where school_id = ${kvp} limit 1`;

    const attempts = [
      await call(admin, 'PUT', `/api/users/${staff!.id}`, { name: staff!.name, email: staff!.email, roleId: role!.id, status: 'active' }),
      await call(admin, 'PUT', `/api/sections/${section!.id}`, { name: section!.name, capacity: 40, classTeacherId: teacher!.id }),
      await call(admin, 'POST', `/api/classes/${section!.classId}/sections`, { name: 'Z', capacity: 40, classTeacherId: teacher!.id }),
      await call(admin, 'POST', `/api/classes/${foreignClass!.id}/sections`, { name: 'Z', capacity: 40 }),
      await call(admin, 'PUT', '/api/fees/structure', { items: [{ classId: foreignClass!.id, feeHeadId: head!.id, amountPaise: 100 }] }),
      await call(admin, 'POST', '/api/circulars', { title: 'Hello', body: 'Hello there', audience: 'classes', classIds: [foreignClass!.id] }),
    ];
    expect(attempts.map((r) => r.status)).toEqual([404, 404, 404, 404, 404, 404]);
  });
});

describe('H3: sign-in limits cannot be dodged', () => {
  const attempt = (app: Awaited<ReturnType<typeof appWith>>, from: string, forwarded: string, identifier = 'nobody@kvp.school') =>
    app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: from, headers: { 'x-forwarded-for': forwarded }, payload: { identifier, password: 'wrong' } }).then((r) => r.statusCode);

  it('ignores an address claimed by a caller who is not the proxy', async () => {
    const app = await appWith({ NODE_ENV: 'development', AUTH_RATE_LIMIT_PER_MIN: 3 });
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push(await attempt(app, '203.0.113.7', `10.8.8.${i}`, `a${i}@x.in`));
    expect(codes).toEqual([401, 401, 401, 429, 429]);
    await app.close();
  });

  it('behind the proxy, counts the address the proxy added, not what the caller put first', async () => {
    const app = await appWith({ NODE_ENV: 'development', AUTH_RATE_LIMIT_PER_MIN: 3 });
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push(await attempt(app, '127.0.0.1', `10.8.8.${i}, 198.51.100.4`, `b${i}@x.in`));
    expect(codes).toEqual([401, 401, 401, 429, 429]);
    await app.close();
  });

  it('locks one account after repeated wrong passwords from many addresses', async () => {
    const app = await appWith({ NODE_ENV: 'development', AUTH_RATE_LIMIT_PER_MIN: 1000 });
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push(await attempt(app, `203.0.113.${i + 10}`, '', 'principal@kvp.school'));
    expect(codes.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(codes[10]).toBe(429);
    // Even the right password waits, and other accounts are not affected.
    const right = (identifier: string) => app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier, password: PASSWORD } }).then((r) => r.statusCode);
    expect(await right('principal@kvp.school')).toBe(429);
    expect(await right('accounts@kvp.school')).toBe(200);
    await app.close();
  });
});

describe('H4: a job belongs to one worker at a time', () => {
  it('is not taken again while the first worker is still on it', async () => {
    let arrived!: () => void;
    let release!: () => void;
    const started = new Promise<void>((r) => { arrived = r; });
    const held = new Promise<void>((r) => { release = r; });
    let sent = 0;
    const sms = createServer((_req, res) => { sent++; arrived(); void held.then(() => res.end('ok')); });
    await new Promise<void>((r) => sms.listen(0, '127.0.0.1', r));
    const port = (sms.address() as { port: number }).port;

    await owner.sql`delete from outbox where status = 'pending'`;
    await owner.sql`insert into outbox (school_id, kind, payload) values (${kvp}, 'sms.otp', ${owner.sql.json({ phone: '+919876500001', code: '123456' })})`;
    const app = await getApp();
    const slow = { ...config, SMS_PROVIDER: 'webhook' as const, SMS_WEBHOOK_URL: `http://127.0.0.1:${port}/` };
    const silent = { info: () => {}, error: () => {} };
    const first = createWorker(app.deps.db, slow, silent).tick();
    await started;
    expect(await createWorker(app.deps.db, slow, silent).tick()).toBe(0);
    release();
    expect(await first).toBe(1);
    expect(sent).toBe(1);
    sms.close();
  });
});

describe('smaller findings', () => {
  it('M4: exported text cannot run as a spreadsheet formula; numbers stay numbers', () => {
    const csv = toCsv([{ a: '=HYPERLINK("x")', b: '+cmd', c: '@a', d: -250.5, e: '+919876500001' }], ['a', 'b', 'c', 'd', 'e'].map((k) => ({ key: k, label: k })));
    expect(csv.split('\r\n')[1]).toBe(`"'=HYPERLINK(""x"")",'+cmd,'@a,-250.5,+919876500001`);
  });

  it('M5: production refuses to show login codes', () => {
    const env = { DATABASE_URL: 'postgres://o@127.0.0.1/x', DATABASE_URL_APP: 'postgres://a@127.0.0.1/x', JWT_SECRET: 'x'.repeat(40) };
    expect(() => loadConfig({ ...env, NODE_ENV: 'production', OTP_DEV_ECHO: 'true' })).toThrow(/OTP_DEV_ECHO/);
    expect(loadConfig({ ...env, NODE_ENV: 'production' }).FEE_TEST_PAYMENTS).toBe(false);
  });
});

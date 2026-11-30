import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { addDaysTo, subscriptionState } from '../src/core/subscription.js';
import { todayIn } from '../src/core/util.js';
import { hmac } from '../src/modules/fees/gateways.js';
import { call, closeApp, config, getApp, login, ownerDb, parentLogin } from './helpers.js';

const owner = ownerDb();
let admin: string;
let platform: string;
let kvp: string;
let other: string;
let original: { plan: string; paidUntil: string | null };
const today = todayIn('Asia/Kolkata');

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  platform = await login('admin@ethersoftex.org');
  const schools = await owner.sql<{ id: string; name: string }[]>`select id, name from schools`;
  kvp = schools.find((s) => s.name.startsWith('Kashi'))!.id;
  other = schools.find((s) => s.name.startsWith('Gomti'))!.id;
  [original] = await owner.sql<(typeof original)[]>`select plan, paid_until from schools where id = ${kvp}` as any;
});
afterAll(async () => {
  await owner.sql`update schools set plan = ${original.plan}, paid_until = ${original.paidUntil} where id = ${kvp}`;
  await owner.sql`delete from school_gateways`;
  await owner.sql`delete from settings where school_id = ${kvp} and key = 'payments.gateway'`;
  await owner.sql`delete from plans where key = 'money_test' and not exists (select 1 from subscription_payments where plan_key = 'money_test')`;
  await owner.close();
  await closeApp();
});

describe('a school collects fees into its own account', () => {
  const secret = 'whsec_own';

  it('saves keys encrypted and never returns the secrets', async () => {
    expect((await call(admin, 'PUT', '/api/school/payment-account', { keyId: 'rzp_live_Abc123456', keySecret: '' })).status).toBe(400);
    expect((await call(admin, 'PUT', '/api/school/payment-account', { keyId: 'not-a-key', keySecret: 'x' })).status).toBe(400);
    const r = await call(admin, 'PUT', '/api/school/payment-account', { keyId: 'rzp_live_Abc123456', keySecret: 'top-secret-value', webhookSecret: secret });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ configured: true, keyId: 'rzp_live_Abc123456', hasWebhookSecret: true });
    expect(r.raw).not.toContain('top-secret-value');
    expect(r.body.webhookUrls.razorpay).toContain(`/api/payments/webhook/razorpay/${kvp}`);
    const [row] = await owner.sql<{ keySecret: string }[]>`select key_secret from school_gateways where school_id = ${kvp}`;
    expect(row!.keySecret).not.toContain('top-secret-value');
    // Changing only the key id without its secret is refused.
    expect((await call(admin, 'PUT', '/api/school/payment-account', { keyId: 'rzp_live_Zzz999999' })).status).toBe(400);
    expect((await call(await login('teacher@kvp.school'), 'GET', '/api/school/payment-account')).status).toBe(403);
    expect((await call(await parentLogin(), 'GET', '/api/parent/home')).body.onlinePayments).toBe(true);
  });

  it('accepts only its own school\'s webhook signature', async () => {
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_unknown', amount: 100, method: 'upi' } } } });
    const app = await getApp();
    const send = (school: string, sig: string) => app.inject({ method: 'POST', url: `/api/payments/webhook/razorpay/${school}`, headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig }, payload: body }).then((x) => x.statusCode);
    expect(await send(kvp, hmac(secret, body))).toBe(200);
    expect(await send(kvp, hmac('another', body))).toBe(400);
    expect(await send(other, hmac(secret, body))).toBe(400);
  });

  it('never falls back to the platform\'s keys', async () => {
    await call(admin, 'DELETE', '/api/school/payment-account');
    const app = await buildApp({ ...config, FEE_TEST_PAYMENTS: false, RAZORPAY_KEY_ID: 'rzp_live_Platform', RAZORPAY_KEY_SECRET: 'platform-secret' }, { logger: false });
    await app.ready();
    const token = await parentLogin();
    const home = await app.inject({ method: 'GET', url: '/api/parent/home', headers: { authorization: `Bearer ${token}` } });
    expect(home.json().onlinePayments).toBe(false);
    const [inv] = await owner.sql<{ id: string }[]>`select i.id from invoices i join guardians g on g.student_id = i.student_id join users u on u.id = g.user_id
      where u.phone = '+919876500001' and u.school_id = ${kvp} and i.status in ('due', 'partial', 'overdue') limit 1`;
    const order = await app.inject({ method: 'POST', url: '/api/payments/orders', headers: { authorization: `Bearer ${token}` }, payload: { invoiceId: inv!.id } });
    expect(order.statusCode).toBe(503);
    await app.close();
  });
});

describe('plan states', () => {
  it('active, expiring, grace, then read-only', () => {
    expect(subscriptionState(null, '2030-01-01', 15).state).toBe('active');
    expect(subscriptionState('2030-06-30', '2030-01-01', 15).state).toBe('active');
    expect(subscriptionState('2030-01-10', '2030-01-01', 15).state).toBe('expiring');
    expect(subscriptionState('2030-01-01', '2030-01-02', 15).state).toBe('past_due');
    expect(subscriptionState('2030-01-01', '2030-01-16', 15).state).toBe('past_due');
    expect(subscriptionState('2030-01-01', '2030-01-17', 15).state).toBe('read_only');
  });
});

describe('an ended plan', () => {
  const setPaidUntil = (d: string | null) => call(platform, 'PATCH', `/api/platform/schools/${kvp}`, { paidUntil: d });
  const holiday = (token: string) => call(token, 'POST', '/api/holidays', { date: '2031-03-03', name: 'Plan test' });
  afterAll(async () => { await owner.sql`delete from holidays where name = 'Plan test'`; await setPaidUntil(null); });

  it('keeps full use during the grace days', async () => {
    expect((await setPaidUntil(addDaysTo(today, -5))).status).toBe(200);
    expect((await holiday(admin)).status).toBe(201);
    expect((await call(admin, 'GET', '/api/auth/me')).body.subscription.state).toBe('past_due');
    await owner.sql`delete from holidays where name = 'Plan test'`;
  });

  it('then allows reading and exporting but not changing', async () => {
    await setPaidUntil(addDaysTo(today, -40));
    const blocked = await holiday(admin);
    expect(blocked.status).toBe(402);
    expect(blocked.body.error.code).toBe('SUBSCRIPTION_EXPIRED');
    expect((await call(admin, 'GET', '/api/students?pageSize=1')).status).toBe(200);
    expect((await call(admin, 'GET', '/api/students/export.csv')).status).toBe(200);
    expect((await call(admin, 'GET', '/api/subscription')).body.state).toBe('read_only');
    // Signing in still works, and safety checks are not cut off.
    expect(await login('admin@kvp.school')).toBeTruthy();
    expect((await call(await login('teacher@kvp.school'), 'POST', '/api/pickup/00000000-0000-0000-0000-000000000000/confirm')).status).not.toBe(402);
  });

  it('is restored by paying, which adds a period', async () => {
    await owner.sql`insert into plans (key, name, price_paise, is_public) values ('money_test', 'Money test', 10000, true) on conflict (key) do nothing`;
    const app = await buildApp({ ...config, SIGNUP_TEST_PAYMENTS: true }, { logger: false });
    await app.ready();
    const send = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${admin}` }, payload }).then((r) => ({ status: r.statusCode, body: r.json() }));
    const order = await send('/api/subscription/order', { plan: 'money_test', cycle: 'yearly' });
    expect(order.status).toBe(200);
    const [{ n }] = await owner.sql<{ n: number }[]>`select count(*)::int as n from students where school_id = ${kvp} and status = 'active'`;
    expect(order.body.basePaise).toBe(10000 * n);
    expect((await send('/api/subscription/verify', { gatewayOrderId: order.body.gatewayOrderId, paymentId: 'pay_1', signature: 'wrong' })).status).toBe(400);
    const paid = await send('/api/subscription/test-pay', { gatewayOrderId: order.body.gatewayOrderId });
    expect(paid.status).toBe(200);
    expect(paid.body.paidUntil > addDaysTo(today, 360)).toBe(true);
    // Reporting the same payment again adds nothing.
    expect((await send('/api/subscription/test-pay', { gatewayOrderId: order.body.gatewayOrderId })).body.paidUntil).toBe(paid.body.paidUntil);
    expect((await holiday(admin)).status).toBe(201);
    expect((await call(admin, 'GET', '/api/subscription')).body.payments).toHaveLength(1);
    await owner.sql`delete from subscription_payments where plan_key = 'money_test'`;
    await owner.sql`update schools set plan = ${original.plan} where id = ${kvp}`;
    await app.close();
  });

  it('applies the plan\'s student limit to new admissions', async () => {
    await owner.sql`insert into plans (key, name, student_limit) values ('money_test', 'Money test', 1) on conflict (key) do update set student_limit = 1`;
    await owner.sql`update schools set plan = 'money_test', paid_until = null where id = ${kvp}`;
    const [section] = await owner.sql<{ id: string }[]>`select id from sections where school_id = ${kvp} limit 1`;
    const r = await call(admin, 'POST', '/api/students', { admissionNo: 'LIMIT-1', firstName: 'Over', gender: 'M', sectionId: section!.id });
    expect(r.status).toBe(402);
    expect(r.body.error.code).toBe('PLAN_LIMIT');
    await owner.sql`update schools set plan = ${original.plan} where id = ${kvp}`;
  });
});

describe('onboarding asks how parents will pay', () => {
  const made: string[] = [];
  afterAll(async () => { await owner.sql`delete from schools where code in ${owner.sql(made)}`; });

  const onboard = async (code: string, feeCollection?: string) => {
    made.push(code);
    const r = await call(platform, 'POST', '/api/platform/schools', {
      code, name: `Choice School ${code}`, feeCollection,
      admin: { name: 'Head', email: `${code.toLowerCase()}@example.invalid`, password: 'Choice@12345' },
      academicYear: { name: '2030-31', startsOn: '2030-04-01', endsOn: '2031-03-31' },
    });
    expect(r.status).toBe(201);
    const token = await login(`${code.toLowerCase()}@example.invalid`, 'Choice@12345');
    const me = (await call(token, 'GET', '/api/auth/me')).body;
    const settings = (await call(token, 'GET', '/api/settings')).body as { key: string; value: unknown }[];
    const value = (key: string) => settings.find((s) => s.key === key)!.value;
    return { token, me, gateway: value('payments.gateway'), enabled: value('payments.online_enabled') };
  };

  it('own Razorpay: reminds the admin until the keys are saved', async () => {
    const s = await onboard('CHOICE-RZP', 'razorpay');
    expect([s.gateway, s.enabled]).toEqual(['razorpay', true]);
    expect(s.me.paymentSetupPending).toBe(true);
    await call(s.token, 'PUT', '/api/school/payment-account', { keyId: 'rzp_test_Choice123', keySecret: 'secret' });
    const after = (await call(s.token, 'GET', '/api/auth/me')).body;
    expect(after.paymentSetupPending).toBe(false);
    expect(after.settings['payments.online_enabled']).toBe(true);
  });

  it('counter only: online payment is off, with no reminder, until keys are added', async () => {
    const s = await onboard('CHOICE-CTR', 'counter');
    expect(s.enabled).toBe(false);
    expect(s.me.paymentSetupPending).toBe(false);
    await call(s.token, 'PUT', '/api/school/payment-account', { keyId: 'rzp_test_Choice456', keySecret: 'secret' });
    expect((await call(s.token, 'GET', '/api/auth/me')).body.settings['payments.online_enabled']).toBe(true);
  });

  it('not decided: nothing is changed', async () => {
    const s = await onboard('CHOICE-LTR');
    expect([s.gateway, s.enabled]).toEqual(['mock', true]);
    expect(s.me.paymentSetupPending).toBe(false);
  });
});

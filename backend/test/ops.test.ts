import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { addDaysTo } from '../src/core/subscription.js';
import { todayIn } from '../src/core/util.js';
import { cleanUp, planReminder } from '../src/jobs/housekeeping.js';
import { hmac } from '../src/modules/fees/gateways.js';
import { call, closeApp, config, getApp, login, ownerDb } from './helpers.js';

const owner = ownerDb();
let admin: string;
let kvp: string;

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  kvp = (await owner.sql<{ id: string }[]>`select id from schools where name like 'Kashi%'`)[0]!.id;
});
afterAll(async () => {
  await owner.sql`delete from school_gateways`;
  await owner.sql`delete from settings where school_id = ${kvp} and key = 'payments.gateway'`;
  await owner.sql`delete from payment_orders where gateway_order_id = 'order_late_1'`;
  await owner.close();
  await closeApp();
});

describe('online money for a bill already paid', () => {
  it('is noted for the office, once, instead of being refused for ever', async () => {
    await call(admin, 'PUT', '/api/school/payment-account', { keyId: 'rzp_test_LatePay12', keySecret: 's', webhookSecret: 'late-secret' });
    const [inv] = await owner.sql<{ id: string }[]>`select id from invoices where school_id = ${kvp} and status = 'paid' limit 1`;
    await owner.sql`insert into payment_orders (school_id, invoice_id, amount_paise, gateway, gateway_order_id) values (${kvp}, ${inv!.id}, 100, 'razorpay', 'order_late_1')`;
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_late_1', order_id: 'order_late_1', amount: 100, method: 'upi' } } } });
    const app = await getApp();
    const send = () => app.inject({ method: 'POST', url: `/api/payments/webhook/razorpay/${kvp}`, headers: { 'content-type': 'application/json', 'x-razorpay-signature': hmac('late-secret', body) }, payload: body });
    expect((await send()).statusCode).toBe(200);
    expect((await send()).statusCode).toBe(200);
    expect(await owner.sql`select 1 from audit_log where action = 'payment.needs_review' and meta->>'gatewayPaymentId' = 'pay_late_1'`).toHaveLength(1);
    expect(await owner.sql`select 1 from payments where gateway_payment_id = 'pay_late_1'`).toHaveLength(0);
    expect((await owner.sql`select 1 from notifications where school_id = ${kvp} and kind = 'payment.review'`).length).toBeGreaterThan(0);
  });
});

describe('plan reminders and clean-up', () => {
  it('reminds on the set days only', async () => {
    const app = await getApp();
    const today = todayIn('Asia/Kolkata');
    const remind = () => app.deps.db.tenant({ schoolId: kvp, userId: null }, (tx) => planReminder(tx, config, kvp, today));
    const [before] = await owner.sql<{ paidUntil: string | null }[]>`select paid_until from schools where id = ${kvp}`;
    for (const [offset, sends] of [[30, false], [7, true], [3, false], [1, true], [-1, true], [-5, false], [-16, true]] as const) {
      await owner.sql`update schools set paid_until = ${addDaysTo(today, offset)} where id = ${kvp}`;
      expect(await remind(), `${offset} days`).toBe(sends);
    }
    await owner.sql`update schools set paid_until = ${before!.paidUntil} where id = ${kvp}`;
    await owner.sql`delete from notifications where school_id = ${kvp} and kind = 'plan'`;
  });

  it('removes only old codes, sessions and finished jobs', async () => {
    await owner.sql`insert into otp_codes (phone, code_hash, expires_at, created_at) values ('+910000000001', 'x', now(), now() - interval '30 days'), ('+910000000002', 'x', now(), now())`;
    const removed = await cleanUp((await getApp()).deps.db);
    expect(removed.otpCodes).toBeGreaterThanOrEqual(1);
    expect(await owner.sql`select 1 from otp_codes where phone = '+910000000002'`).toHaveLength(1);
    expect(await owner.sql`select 1 from otp_codes where phone = '+910000000001'`).toHaveLength(0);
  });
});

describe('API documentation and data export', () => {
  it('hides the docs on a production server', async () => {
    const app = await buildApp({ ...config, NODE_ENV: 'production' }, { logger: false });
    await app.ready();
    expect((await app.inject({ method: 'GET', url: '/api/docs/json' })).statusCode).toBe(404);
    await app.close();
    expect((await (await getApp()).inject({ method: 'GET', url: '/api/docs/json' })).statusCode).toBe(200);
  });

  it('gives a school its own records, without passwords or keys', async () => {
    expect((await call(await login('teacher@kvp.school'), 'GET', '/api/school/data-export')).status).toBe(403);
    const r = await call(admin, 'GET', '/api/school/data-export');
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toContain('school-data-');
    const data = r.body;
    expect(data.school.id).toBe(kvp);
    expect(data.students.length).toBeGreaterThan(100);
    expect(data.students.every((s: any) => s.schoolId === kvp)).toBe(true);
    expect(data.users.every((u: any) => !('passwordHash' in u) && !('totpSecret' in u))).toBe(true);
    expect(data.school_gateways).toBeUndefined();
    expect(r.raw).not.toContain('$2a$');
  });
});

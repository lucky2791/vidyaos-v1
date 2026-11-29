import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hmac } from '../src/modules/fees/gateways.js';
import { call, closeApp, config, getApp, login, ownerDb } from './helpers.js';

describe('plans and website signup', () => {
  let platform: string;
  let n = 0;
  const order = (over: Record<string, any> = {}) => {
    n++;
    return {
      plan: 'standard', cycle: 'yearly', students: 200,
      school: { name: 'Sunrise Public School', board: 'CBSE', city: 'Kanpur', state: 'Uttar Pradesh' },
      admin: { name: 'Asha Verma', email: `asha${n}@sunrise.example`, phone: `98390000${String(10 + n)}`, password: 'Sunrise@12345' },
      acceptTerms: true, ...over,
    };
  };
  const buy = (body: unknown) => call(null, 'POST', '/api/public/signup', body);
  const plan = async (key: string) => (await call(platform, 'GET', '/api/platform/plans')).body.plans.find((p: any) => p.key === key);

  beforeAll(async () => {
    await getApp();
    config.SIGNUP_TEST_PAYMENTS = true;
    platform = await login('admin@ethersoftex.org');
  });
  afterAll(async () => {
    config.SIGNUP_TEST_PAYMENTS = false;
    // Leave the shared test data as it was.
    const db = ownerDb();
    await db.system(async (tx) => {
      const made = (await tx<{ schoolId: string }[]>`select school_id from signup_orders where school_id is not null`).map((r) => r.schoolId);
      await tx`delete from signup_orders`;
      if (made.length) {
        await tx`delete from outbox where school_id in ${tx(made)}`;
        await tx`delete from audit_log where school_id in ${tx(made)}`;
        await tx`delete from users where school_id in ${tx(made)}`;
        await tx`delete from schools where id in ${tx(made)}`;
      }
      await tx`delete from plans where key = 'campus'`;
      await tx`update plans set price_paise = 0, min_yearly_paise = 0, self_serve = false`;
    });
    await db.close();
    await closeApp();
  });

  it('sells nothing until the platform sets a price', async () => {
    const shown = (await call(null, 'GET', '/api/public/plans')).body;
    expect(shown.plans.map((p: any) => p.key)).toEqual(['trial', 'standard', 'premium']);
    expect(shown.plans.every((p: any) => p.pricePaise === 0)).toBe(true);
    expect(shown.gstPercent).toBe(18);
    expect((await buy(order())).status).toBe(400);
    expect((await buy(order({ plan: 'trial', students: 50 }))).status).toBe(400); // free start is off
  });

  it('creates, prices and hides plans', async () => {
    const body = { name: 'Campus', pricePaise: 50000, minYearlyPaise: 2_000_000, features: ['One', 'Two'], isPublic: false };
    expect((await call(platform, 'POST', '/api/platform/plans', { key: 'campus', ...body })).status).toBe(201);
    expect((await call(platform, 'POST', '/api/platform/plans', { key: 'campus', ...body })).status).toBe(409);
    expect((await buy(order({ plan: 'campus' }))).status).toBe(404); // not public
    expect((await call(platform, 'PUT', '/api/platform/plans/standard', { ...(await plan('standard')), pricePaise: 30000, minYearlyPaise: 1_000_000 })).status).toBe(200);
  });

  it('works out the amount itself and creates the school only after a valid payment', async () => {
    const monthly = await buy(order({ cycle: 'monthly', students: 10 }));
    // The yearly minimum applies, a month is a tenth of it, then 18% GST.
    expect(monthly.body).toMatchObject({ status: 'payment_required', basePaise: 100_000, gstPaise: 18_000, amountPaise: 118_000 });

    const made = await buy({ ...order(), amountPaise: 100 });
    expect(made.status).toBe(201);
    expect(made.body.amountPaise).toBe(200 * 30000 * 1.18);
    const url = `/api/public/signup/${made.body.orderId}`;
    expect((await call(null, 'GET', url)).body.status).toBe('waiting');
    expect((await call(null, 'POST', `${url}/pay`, { paymentId: 'pay_fake123', signature: 'x'.repeat(64) })).status).toBe(400);

    const signature = hmac(config.MOCK_GATEWAY_SECRET, `${made.body.gatewayOrderId}|pay_good123`);
    const paid = await call(null, 'POST', `${url}/pay`, { paymentId: 'pay_good123', signature });
    expect(paid.body).toMatchObject({ status: 'ready', schoolName: 'Sunrise Public School' });
    const again = await call(null, 'POST', `${url}/pay`, { paymentId: 'pay_good123', signature });
    expect(again.body.schoolCode).toBe(paid.body.schoolCode);

    // The new admin can sign in to a working, empty school.
    const admin = await login(paid.body.adminEmail, 'Sunrise@12345');
    const me = (await call(admin, 'GET', '/api/auth/me')).body;
    expect(me.school.name).toBe('Sunrise Public School');
    expect((await call(admin, 'GET', '/api/classes')).status).toBe(200);
    expect((await call(admin, 'GET', '/api/students')).body.total).toBe(0);

    const rows = (await call(platform, 'GET', '/api/platform/signups')).body;
    const row = rows.find((r: any) => r.id === made.body.orderId);
    expect(row).toMatchObject({ status: 'provisioned', amountPaise: 7_080_000, gateway: 'mock' });
    expect(JSON.stringify(rows)).not.toContain('passwordHash');
    const db = ownerDb();
    const [school] = await db.system((tx) => tx<any[]>`select plan, paid_until from schools where id = ${row.schoolId}`);
    await db.close();
    expect(school.plan).toBe('standard');
    expect(String(school.paidUntil) > new Date().toISOString().slice(0, 10)).toBe(true);
  });

  it('rejects bots, weak input and the test gateway when it is not allowed', async () => {
    expect((await buy(order({ website: 'http://spam.example' }))).status).toBe(400);
    expect((await buy(order({ acceptTerms: false }))).status).toBe(400);
    expect((await buy(order({ admin: { name: 'A B', email: 'a@b.example', phone: '12345', password: 'Sunrise@12345' } }))).status).toBe(400);
    const made = await buy(order());
    config.SIGNUP_TEST_PAYMENTS = false;
    expect((await call(null, 'POST', `/api/public/signup/${made.body.orderId}/test-pay`)).status).toBe(404);
    expect((await buy(order())).status).toBe(503);
    config.SIGNUP_TEST_PAYMENTS = true;
    const was = config.NODE_ENV;
    config.NODE_ENV = 'production';
    expect((await call(null, 'POST', `/api/public/signup/${made.body.orderId}/test-pay`)).status).toBe(404);
    config.NODE_ENV = was;
  });

  it('starts a free trial only when the platform allows it', async () => {
    expect((await call(platform, 'PUT', '/api/platform/plans/trial', { ...(await plan('trial')), selfServe: true })).status).toBe(200);
    expect((await buy(order({ plan: 'trial', students: 500 }))).status).toBe(400); // over the limit
    const free = await buy(order({ plan: 'trial', students: 60 }));
    expect(free.body.status).toBe('ready');
    expect(await login(free.body.adminEmail, 'Sunrise@12345')).toBeTruthy();
  });
});

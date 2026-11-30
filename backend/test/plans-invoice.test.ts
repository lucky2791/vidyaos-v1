import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { moduleOf } from '../src/core/modules.js';
import { splitTax } from '../src/modules/schools/taxinvoice.js';
import { call, closeApp, config, getApp, login, ownerDb, parentLogin } from './helpers.js';

const owner = ownerDb();
let admin: string;
let platform: string;
let kvp: string;
let original: { plan: string; paidUntil: string | null };

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  platform = await login('admin@ethersoftex.org');
  kvp = (await owner.sql<{ id: string }[]>`select id from schools where name like 'Kashi%'`)[0]!.id;
  original = (await owner.sql`select plan, paid_until from schools where id = ${kvp}`)[0] as unknown as typeof original;
});
afterAll(async () => {
  await owner.sql`update schools set plan = ${original.plan}, paid_until = ${original.paidUntil} where id = ${kvp}`;
  await owner.sql`delete from platform_invoices`;
  await owner.sql`delete from subscription_payments where plan_key = 'parts_test'`;
  await owner.sql`delete from plans where key = 'parts_test'`;
  await owner.sql`delete from platform_settings where key like 'billing.seller_%' or key like 'billing.invoice_seq_%'`;
  await owner.close();
  await closeApp();
});

describe('plan modules', () => {
  it('maps addresses to parts of the product', () => {
    expect(moduleOf('/api/exams/1/publish?x=1')).toBe('exams');
    expect(moduleOf('/api/parent/children/abc/bus')).toBe('transport');
    expect(moduleOf('/api/parent/children/abc/attendance')).toBeNull();
    expect(moduleOf('/api/students')).toBeNull();
  });

  it('refuses what the plan leaves out, for staff and parents, and nothing else', async () => {
    const body = { name: 'Parts test', pricePaise: 20000, isPublic: true, excludedModules: ['homework', 'transport'] };
    expect((await call(platform, 'POST', '/api/platform/plans', { key: 'parts_test', ...body })).status).toBe(201);
    expect((await call(platform, 'PUT', '/api/platform/plans/parts_test', { ...body, excludedModules: ['nonsense'] })).status).toBe(400);
    expect((await call(admin, 'GET', '/api/homework')).status).toBe(200);
    await owner.sql`update schools set plan = 'parts_test' where id = ${kvp}`;
    const r = await call(admin, 'GET', '/api/homework');
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('NOT_IN_PLAN');
    expect((await call(admin, 'GET', '/api/transport/routes')).status).toBe(403);
    expect((await call(admin, 'GET', '/api/students?pageSize=1')).status).toBe(200);
    const parent = await parentLogin();
    const me = (await call(parent, 'GET', '/api/auth/me')).body;
    expect(me.excludedModules).toEqual(['homework', 'transport']);
    expect((await call(parent, 'GET', `/api/parent/children/${me.children[0].id}/homework`)).status).toBe(403);
    await owner.sql`update schools set plan = ${original.plan} where id = ${kvp}`;
  });
});

describe('tax invoices for plan payments', () => {
  it('splits the tax by state', () => {
    expect(splitTax(1801, 'Uttar Pradesh', 'uttar pradesh')).toEqual({ cgstPaise: 900, sgstPaise: 901, igstPaise: 0 });
    expect(splitTax(1800, 'Uttar Pradesh', 'Bihar')).toEqual({ cgstPaise: 0, sgstPaise: 0, igstPaise: 1800 });
    expect(splitTax(1800, '', '')).toEqual({ cgstPaise: 0, sgstPaise: 0, igstPaise: 1800 });
  });

  it('is issued once, only after a GSTIN is saved, with gap-free numbers', async () => {
    const app = await buildApp({ ...config, SIGNUP_TEST_PAYMENTS: true }, { logger: false });
    await app.ready();
    const pay = async () => {
      const send = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${admin}` }, payload }).then((x) => x.json());
      const order = await send('/api/subscription/order', { plan: 'parts_test', cycle: 'monthly' });
      await send('/api/subscription/test-pay', { gatewayOrderId: order.gatewayOrderId });
      await send('/api/subscription/test-pay', { gatewayOrderId: order.gatewayOrderId });
    };
    const invoices = async () => (await call(admin, 'GET', '/api/subscription')).body.invoices;

    await pay();
    expect(await invoices()).toHaveLength(0);
    expect((await call(platform, 'PUT', '/api/platform/billing-profile', { name: 'Ethersoftex Pvt Ltd', gstin: '123' })).status).toBe(400);
    expect((await call(platform, 'PUT', '/api/platform/billing-profile', { name: 'Ethersoftex Pvt Ltd', gstin: '09ABCDE1234F1Z5', state: 'Uttar Pradesh', address: 'Varanasi' })).status).toBe(200);
    expect((await call(admin, 'PUT', '/api/platform/billing-profile', { name: 'x', gstin: '' })).status).toBe(403);

    await owner.sql`update schools set plan = ${original.plan} where id = ${kvp}`;
    await pay();
    await pay();
    const list = await invoices();
    expect(list).toHaveLength(2);
    const numbers = list.map((i: any) => i.number).sort();
    expect(numbers[0]).toMatch(/^VOS\/\d\d-\d\d\/00001$/);
    expect(numbers[1]).toMatch(/00002$/);
    expect(numbers[0].length).toBeLessThanOrEqual(16);
    const pdf = await app.inject({ method: 'GET', url: `/api/subscription/invoices/${list[0].id}.pdf`, headers: { authorization: `Bearer ${admin}` } });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    // Another school cannot read it. (A token is made directly: other tests change passwords.)
    const [other] = await owner.sql<{ id: string }[]>`select u.id from users u join roles r on r.id = u.role_id join schools s on s.id = u.school_id
      where r.key = 'school_admin' and u.status = 'active' and s.status = 'active' and s.id <> ${kvp} limit 1`;
    expect((await call((await getApp()).jwt.sign({ sub: other!.id }), 'GET', `/api/subscription/invoices/${list[0].id}.pdf`)).status).toBe(404);
    await app.close();
  });
});

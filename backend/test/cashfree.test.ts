import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { hmac } from '../src/modules/fees/gateways.js';
import { call, closeApp, getApp, login, ownerDb, parentLogin } from './helpers.js';

// A stand-in for Cashfree: no request leaves this computer.
const sent: { url: string; headers: Record<string, string>; body: any }[] = [];
let orderStatus = 'PAID';
let paidAmount = 0;
const cashfree = () => vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init: RequestInit = {}) => {
  const at = String(url);
  sent.push({ url: at, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : null });
  if (at.endsWith('/orders') && init.method === 'POST') {
    const b = JSON.parse(String(init.body));
    paidAmount = b.order_amount;
    return Response.json({ order_id: b.order_id, payment_session_id: 'session_abc' });
  }
  if (at.endsWith('/payments')) return Response.json([{ cf_payment_id: '9001', payment_status: 'SUCCESS', payment_amount: paidAmount, payment_group: 'net_banking' }]);
  return Response.json({ order_status: orderStatus });
}));

const owner = ownerDb();
let admin: string;
let parent: string;
let kvp: string;

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  parent = await parentLogin();
  kvp = (await owner.sql<{ id: string }[]>`select id from schools where name like 'Kashi%'`)[0]!.id;
});
afterEach(() => { vi.unstubAllGlobals(); sent.length = 0; orderStatus = 'PAID'; });
afterAll(async () => {
  await owner.sql`delete from school_gateways`;
  await owner.sql`delete from settings where school_id = ${kvp} and key = 'payments.gateway'`;
  await owner.sql`delete from platform_settings where key like 'cashfree.%' or key = 'payments.provider'`;
  await owner.close();
  await closeApp();
});

const dueInvoice = async () => (await owner.sql<{ id: string; number: string }[]>`
  select i.id, i.number from invoices i join guardians g on g.student_id = i.student_id join users u on u.id = g.user_id
  where u.phone = '+919876500001' and u.school_id = ${kvp} and i.status in ('due', 'partial', 'overdue') limit 1`)[0]!;

describe('a school collects fees with Cashfree', () => {
  it('saves the keys with a test or live mode', async () => {
    const r = await call(admin, 'PUT', '/api/school/payment-account', { provider: 'cashfree', mode: 'sandbox', keyId: 'TEST12345app', keySecret: 'cfsk_test_secret' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ configured: true, provider: 'cashfree', mode: 'sandbox' });
    expect(r.raw).not.toContain('cfsk_test_secret');
    expect(r.body.webhookUrls.cashfree).toContain(`/api/payments/webhook/cashfree/${kvp}`);
    expect((await call(parent, 'GET', '/api/parent/home')).body.onlinePayments).toBe(true);
  });

  it('records a payment only after Cashfree itself says it is paid', async () => {
    cashfree();
    const inv = await dueInvoice();
    const order = await call(parent, 'POST', '/api/payments/orders', { invoiceId: inv.id });
    expect(order.status).toBe(200);
    expect(order.body).toMatchObject({ gateway: 'cashfree', sessionId: 'session_abc', mode: 'sandbox' });
    expect(sent[0]!.url).toBe('https://sandbox.cashfree.com/pg/orders');
    expect(sent[0]!.headers).toMatchObject({ 'x-client-id': 'TEST12345app', 'x-client-secret': 'cfsk_test_secret' });
    expect(sent[0]!.body).toMatchObject({ order_currency: 'INR', order_amount: order.body.amountPaise / 100, customer_details: { customer_phone: '9876500001' } });

    // The browser's word is not enough.
    orderStatus = 'ACTIVE';
    expect((await call(parent, 'POST', '/api/payments/verify', { orderId: order.body.orderId })).status).toBe(400);
    orderStatus = 'PAID';
    const ok = await call(parent, 'POST', '/api/payments/verify', { orderId: order.body.orderId });
    expect(ok.status).toBe(200);
    expect(ok.body.invoice.status).toBe('paid');
    expect((await owner.sql`select method, gateway from payments where gateway_payment_id = 'cf_9001'`)[0]).toMatchObject({ method: 'netbanking', gateway: 'cashfree' });
    expect((await call(parent, 'POST', '/api/payments/verify', { orderId: order.body.orderId })).body.duplicate).toBe(true);
  });

  it('accepts only a webhook signed with this school\'s secret', async () => {
    const [inv] = await owner.sql<{ id: string }[]>`select id from invoices where school_id = ${kvp} and status in ('due', 'overdue') limit 1`;
    await owner.sql`insert into payment_orders (school_id, invoice_id, amount_paise, gateway, gateway_order_id) values (${kvp}, ${inv!.id}, 100, 'cashfree', 'vos_hook_1')`;
    const body = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: 'vos_hook_1' }, payment: { cf_payment_id: 77, payment_status: 'SUCCESS', payment_amount: 1, payment_group: 'upi' } } });
    const app = await getApp();
    const send = (secret: string) => app.inject({ method: 'POST', url: `/api/payments/webhook/cashfree/${kvp}`, headers: { 'content-type': 'application/json', 'x-webhook-timestamp': '1700000000', 'x-webhook-signature': hmac(secret, `1700000000${body}`, 'base64') }, payload: body }).then((r) => r.statusCode);
    expect(await send('another')).toBe(400);
    expect(await send('cfsk_test_secret')).toBe(200);
    expect(await send('cfsk_test_secret')).toBe(200);
    expect(await owner.sql`select 1 from payments where gateway_payment_id = 'cf_77'`).toHaveLength(1);
    // The Razorpay address of the same school refuses it.
    expect((await app.inject({ method: 'POST', url: `/api/payments/webhook/razorpay/${kvp}`, headers: { 'content-type': 'application/json', 'x-razorpay-signature': hmac('cfsk_test_secret', body) }, payload: body })).statusCode).toBe(400);
  });
});

describe('the platform can take plan payments with Cashfree', () => {
  it('is chosen and tested on the Integrations screen', async () => {
    const platform = await login('admin@ethersoftex.org');
    expect((await call(platform, 'PUT', '/api/platform/integrations', { values: { 'payments.provider': 'cashfree', 'cashfree.app_id': 'APPID123', 'cashfree.secret_key': 'platform-secret', 'cashfree.mode': 'production' } })).status).toBe(200);
    cashfree();
    expect((await call(platform, 'POST', '/api/platform/integrations/test', { target: 'cashfree' })).status).toBe(200);
    expect(sent[0]!.url).toBe('https://api.cashfree.com/pg/orders/vos_key_check');
    const plans = await call(null, 'GET', '/api/public/plans');
    expect(plans.body).toMatchObject({ onlinePurchase: true, testPayments: false });
  });
});

import { afterAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, parentLogin } from './helpers.js';
import { balanceOf, headsDueInMonth, lateFeeFor, rupeesInWords, statusOf } from '../src/modules/fees/fees.domain.js';
import { hmac } from '../src/modules/fees/gateways.js';

afterAll(closeApp);

describe('fee rules (unit)', () => {
  it('late fee: flat rupees, percent of subtotal, none', () => {
    expect(lateFeeFor(250000, 'flat', 100)).toBe(10000);
    expect(lateFeeFor(250000, 'percent', 2)).toBe(5000);
    expect(lateFeeFor(250000, 'none', 100)).toBe(0);
  });
  it('status from money and dates', () => {
    const inv = { subtotalPaise: 1000, lateFeePaise: 0, discountPaise: 0, paidPaise: 0 };
    expect(statusOf(inv, '2026-11-01', '2026-11-15')).toBe('due');
    expect(statusOf({ ...inv, paidPaise: 400 }, '2026-11-01', '2026-11-15')).toBe('partial');
    expect(statusOf(inv, '2026-11-16', '2026-11-15')).toBe('overdue');
    expect(statusOf({ ...inv, paidPaise: 1000 }, '2026-12-01', '2026-11-15')).toBe('paid');
    expect(balanceOf({ ...inv, discountPaise: 200, paidPaise: 300 })).toBe(500);
  });
  it('billing frequency by month (April start)', () => {
    expect(headsDueInMonth('quarterly', 4)).toBe(true);
    expect(headsDueInMonth('quarterly', 5)).toBe(false);
    expect(headsDueInMonth('quarterly', 1)).toBe(true);
    expect(headsDueInMonth('annual', 4)).toBe(true);
    expect(headsDueInMonth('annual', 10)).toBe(false);
  });
  it('amount in words (Indian numbering)', () => {
    expect(rupeesInWords(12505000)).toBe('One Lakh Twenty Five Thousand Fifty Rupees Only');
    expect(rupeesInWords(260050)).toBe('Two Thousand Six Hundred Rupees and Fifty Paise Only');
  });
});

describe('fees API', () => {
  it('generates invoices for a new period once (re-run skips)', async () => {
    const a = await login('accounts@kvp.school');
    const body = { periodLabel: 'Test Term 2030', issueDate: '2030-01-01', dueDate: '2030-01-10', frequencies: ['monthly'] };
    const first = await call(a, 'POST', '/api/fees/invoices/generate', body);
    expect(first.status).toBe(200);
    expect(first.body.created).toBeGreaterThan(400);
    const again = await call(a, 'POST', '/api/fees/invoices/generate', body);
    expect(again.body.created).toBe(0);
    expect(again.body.skipped).toBe(first.body.created);
  });

  it('counter payment: partial then full, receipts numbered, overpay refused, PDF receipt', async () => {
    const a = await login('accounts@kvp.school');
    const inv = (await call(a, 'GET', '/api/fees/invoices?period=Test Term 2030&pageSize=1')).body.items[0];
    const total = inv.totalPaise;
    const p1 = await call(a, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: 50000, method: 'cash' });
    expect(p1.status).toBe(201);
    expect(p1.body.invoice.status).toBe('partial');
    expect(p1.body.receiptNo).toMatch(/^RCT-\d{4}-\d{5}$/);
    expect((await call(a, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: total, method: 'cash' })).status).toBe(400);
    expect((await call(a, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: 1000, method: 'cheque' })).status).toBe(400); // reference required
    const p2 = await call(a, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: total - 50000, method: 'upi', reference: 'UTR123' });
    expect(p2.body.invoice.status).toBe('paid');
    const pdf = await call(a, 'GET', `/api/fees/payments/${p2.body.paymentId}/receipt.pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.raw.startsWith('%PDF')).toBe(true);
    const invoice = await call(a, 'GET', `/api/fees/invoices/${inv.id}/invoice.pdf`);
    expect(invoice.headers['content-type']).toBe('application/pdf');
    expect(invoice.raw.startsWith('%PDF')).toBe(true);
    // Another school's staff and a parent of another child cannot print it.
    expect((await call(await login('accounts@gvc.school'), 'GET', `/api/fees/invoices/${inv.id}/invoice.pdf`)).status).toBe(404);
    const parent = await parentLogin();
    const mine = (await call(parent, 'GET', '/api/parent/home')).body.children.map((c: any) => c.id);
    if (!mine.includes(inv.studentId)) expect((await call(parent, 'GET', `/api/fees/invoices/${inv.id}/invoice.pdf`)).status).toBe(404);
  });

  it('online payment: order → test checkout → verify (idempotent), tampered signature refused', async () => {
    const p = await parentLogin();
    const home = (await call(p, 'GET', '/api/parent/home')).body;
    const kid = home.children[0];
    const invs = (await call(p, 'GET', `/api/parent/children/${kid.id}/invoices`)).body;
    const open = invs.find((i: any) => i.balancePaise > 0);
    const order = await call(p, 'POST', '/api/payments/orders', { invoiceId: open.id });
    expect(order.status).toBe(200);
    expect(order.body.gateway).toBe('mock');
    const bad = await call(p, 'POST', '/api/payments/verify', { orderId: order.body.orderId, paymentId: 'pay_fake', signature: 'deadbeef' });
    expect(bad.status).toBe(400);
    const done = await call(p, 'POST', `/api/payments/mock/${order.body.orderId}/complete`, { method: 'upi' });
    const v1 = await call(p, 'POST', '/api/payments/verify', done.body);
    expect(v1.status).toBe(200);
    expect(v1.body.invoice.balancePaise).toBe(0);
    const v2 = await call(p, 'POST', '/api/payments/verify', done.body);
    expect(v2.body.duplicate).toBe(true);
    expect(v2.body.paymentId).toBe(v1.body.paymentId);
    const receipt = await call(p, 'GET', `/api/fees/payments/${v1.body.paymentId}/receipt.pdf`);
    expect(receipt.status).toBe(200);
  });

  it('a failed test payment marks the order failed and takes no money', async () => {
    const p = await parentLogin();
    const kid = (await call(p, 'GET', '/api/parent/home')).body.children[1];
    const open = (await call(p, 'GET', `/api/parent/children/${kid.id}/invoices`)).body.find((i: any) => i.balancePaise > 0);
    if (!open) return;
    const order = await call(p, 'POST', '/api/payments/orders', { invoiceId: open.id });
    const fail = await call(p, 'POST', `/api/payments/mock/${order.body.orderId}/complete`, { method: 'card', outcome: 'failure' });
    expect(fail.status).toBe(402);
    const app = await getApp();
    const [o] = await app.deps.db.system((tx) => tx`select status from payment_orders where gateway_order_id = ${order.body.orderId}`);
    expect(o.status).toBe('failed');
  });

  it('Razorpay webhook: verifies signature and records payment.captured once', async () => {
    const app = await getApp();
    const a = await login('accounts@kvp.school');
    const inv = (await call(a, 'GET', '/api/fees/invoices?period=Test Term 2030&status=due&pageSize=1')).body.items[0];
    const [school] = await app.deps.db.system((tx) => tx`select school_id from invoices where id = ${inv.id}`);
    await app.deps.db.system((tx) => tx`insert into payment_orders (school_id, invoice_id, amount_paise, gateway, gateway_order_id) values (${school.schoolId}, ${inv.id}, ${inv.totalPaise}, 'razorpay', 'order_rzp_test_1')`);
    const payload = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_rzp_test_1', order_id: 'order_rzp_test_1', amount: inv.totalPaise, method: 'upi' } } } });
    const secret = 'whsec_test';
    const admin = await login('admin@kvp.school');
    await call(admin, 'PUT', '/api/school/payment-account', { keyId: 'rzp_test_SchoolKey1', keySecret: 'school-secret', webhookSecret: secret });
    const send = (sig: string) => app.inject({ method: 'POST', url: `/api/payments/webhook/razorpay/${school.schoolId}`, headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig }, payload });
    expect((await send('bad')).statusCode).toBe(400);
    expect((await send(hmac(secret, payload))).statusCode).toBe(200);
    expect((await send(hmac(secret, payload))).statusCode).toBe(200);
    const [n] = await app.deps.db.system((tx) => tx`select count(*)::int as n from payments where gateway_payment_id = 'pay_rzp_test_1'`);
    expect(n.n).toBe(1);
    await call(admin, 'DELETE', '/api/school/payment-account');
    await call(admin, 'DELETE', '/api/settings/payments.gateway');
  });

  it('concession and cancel rules', async () => {
    const a = await login('admin@kvp.school');
    const [i1, i2] = (await call(a, 'GET', '/api/fees/invoices?period=Test Term 2030&status=due&pageSize=2')).body.items;
    const d = await call(a, 'POST', `/api/fees/invoices/${i1.id}/discount`, { amountPaise: i1.totalPaise, reason: 'Full scholarship' });
    expect(d.body.status).toBe('paid');
    const c = await call(a, 'POST', `/api/fees/invoices/${i2.id}/cancel`, { reason: 'Left school' });
    expect(c.body.status).toBe('cancelled');
    const paid = (await call(a, 'GET', '/api/fees/invoices?status=partial&pageSize=1')).body.items[0];
    if (paid) expect((await call(a, 'POST', `/api/fees/invoices/${paid.id}/cancel`, { reason: 'try' })).status).toBe(409);
  });

  it('overdue job adds the late fee once and is idempotent', async () => {
    const a = await login('admin@kvp.school');
    const gen = await call(a, 'POST', '/api/fees/invoices/generate', { periodLabel: 'Backlog 2025', issueDate: '2025-12-01', dueDate: '2025-12-10', frequencies: ['monthly'] });
    expect(gen.body.created).toBeGreaterThan(0);
    const r1 = await call(a, 'POST', '/api/fees/run-overdue');
    expect(r1.body.updated).toBeGreaterThanOrEqual(gen.body.created);
    const inv = (await call(a, 'GET', '/api/fees/invoices?period=Backlog 2025&status=overdue&pageSize=1')).body.items[0];
    expect(inv).toBeTruthy();
    const before = (await call(a, 'GET', `/api/fees/invoices/${inv.id}`)).body.lateFeePaise;
    expect(before).toBe(10000);
    await call(a, 'POST', '/api/fees/run-overdue');
    expect((await call(a, 'GET', `/api/fees/invoices/${inv.id}`)).body.lateFeePaise).toBe(before);
  });

  it('fee structure saves and payments export as CSV', async () => {
    const a = await login('admin@kvp.school');
    const s = (await call(a, 'GET', '/api/fees/structure')).body;
    const c = s.classes[0];
    const h = s.heads.find((x: any) => x.code === 'TUITION');
    expect((await call(a, 'PUT', '/api/fees/structure', { items: [{ classId: c.id, feeHeadId: h.id, amountPaise: 199900 }] })).status).toBe(200);
    const s2 = (await call(a, 'GET', '/api/fees/structure')).body;
    expect(s2.amounts.find((x: any) => x.classId === c.id && x.feeHeadId === h.id).amountPaise).toBe(199900);
    const csv = await call(a, 'GET', '/api/fees/payments/export.csv?from=2026-04-01');
    expect(csv.raw).toMatch(/receipt_no,paid_at/);
  });
});

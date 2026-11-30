import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordPayment } from '../src/modules/fees/fees.service.js';
import { call, closeApp, getApp, login, ownerDb, parentLogin } from './helpers.js';

const owner = ownerDb();
let admin: string;
let platform: string;
let teacher: string;
let kvp: string;
let school: { plan: string; paidUntil: string | null };

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  platform = await login('admin@ethersoftex.org');
  teacher = await login('teacher@kvp.school');
  kvp = (await owner.sql<{ id: string }[]>`select id from schools where name like 'Kashi%'`)[0]!.id;
  school = (await owner.sql`select plan, paid_until from schools where id = ${kvp}`)[0] as unknown as typeof school;
});
afterAll(async () => {
  await owner.sql`delete from payment_reversals`;
  await owner.sql`delete from account_entries`;
  await owner.sql`delete from platform_invoices`;
  await owner.sql`delete from subscription_payments where gateway = 'offline'`;
  await owner.sql`delete from platform_settings where key like 'billing.seller_%' or key like 'billing.invoice_seq_%'`;
  await owner.sql`update schools set plan = ${school.plan}, paid_until = ${school.paidUntil} where id = ${kvp}`;
  await owner.close();
  await closeApp();
});

const openInvoice = async () => (await call(admin, 'GET', '/api/fees/invoices?status=open&pageSize=100')).body.items.find((i: any) => i.paidPaise === 0);
const invoice = async (id: string) => (await call(admin, 'GET', `/api/fees/invoices/${id}`)).body;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

describe('taking a payment back', () => {
  it('reopens the bill, keeps the receipt on record and cannot be repeated', async () => {
    const inv = await openInvoice();
    const before = await invoice(inv.id);
    const paid = await call(admin, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: before.balancePaise, method: 'cheque', reference: '445566 SBI' });
    expect(paid.body.invoice.status).toBe('paid');

    expect((await call(teacher, 'POST', `/api/fees/payments/${paid.body.paymentId}/reverse`, { kind: 'bounced', reason: 'no funds' })).status).toBe(403);
    const back = await call(admin, 'POST', `/api/fees/payments/${paid.body.paymentId}/reverse`, { kind: 'bounced', reason: 'Insufficient funds' });
    expect(back.status).toBe(200);
    expect(back.body.invoice.balancePaise).toBe(before.balancePaise);
    expect(back.body.invoice.status).not.toBe('paid');
    expect(back.body.invoice.payments).toHaveLength(0);
    expect((await call(admin, 'POST', `/api/fees/payments/${paid.body.paymentId}/reverse`, { kind: 'bounced', reason: 'again' })).status).toBe(404);

    // The day's book shows it coming in and going out again.
    const book = (await call(admin, 'GET', `/api/reports/day-book?from=${today()}&to=${today()}`)).body;
    const mine = book.items.filter((r: any) => r.voucherNo === paid.body.receiptNo);
    expect(mine.map((r: any) => r.type)).toEqual(['Fee receipt', 'Receipt reversed']);
    expect(mine[0].inPaise).toBe(mine[1].outPaise);

    const statement = (await call(admin, 'GET', `/api/reports/student-ledger?studentId=${before.studentId}`)).body;
    expect(statement.balancePaise).toBe(statement.items.at(-1).balancePaise);
    const [{ due }] = await owner.sql<{ due: number }[]>`select coalesce(sum(subtotal_paise + late_fee_paise - discount_paise - paid_paise), 0)::int as due from invoices where student_id = ${before.studentId} and status <> 'cancelled'`;
    expect(statement.balancePaise).toBe(due);
  });

  it('refuses the wrong kind, and does not take an online payment in again', async () => {
    const inv = await openInvoice();
    const cash = await call(admin, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: 100, method: 'cash' });
    expect((await call(admin, 'POST', `/api/fees/payments/${cash.body.paymentId}/reverse`, { kind: 'bounced', reason: 'not a cheque' })).status).toBe(400);
    expect((await call(admin, 'POST', `/api/fees/payments/${cash.body.paymentId}/reverse`, { kind: 'refunded', reason: 'how?' })).status).toBe(400);
    expect((await call(admin, 'POST', `/api/fees/payments/${cash.body.paymentId}/reverse`, { kind: 'mistake', reason: 'Wrong student' })).status).toBe(200);

    const app = await getApp();
    const record = () => app.deps.db.tenant({ schoolId: kvp, userId: null }, (tx) =>
      recordPayment(tx, kvp, { invoiceId: inv.id, amountPaise: 100, method: 'upi', gateway: 'razorpay', gatewayPaymentId: 'pay_reversed_1' }));
    const online = await record();
    expect((await call(admin, 'POST', `/api/fees/payments/${online.paymentId}/reverse`, { kind: 'mistake', reason: 'not possible' })).status).toBe(400);
    expect((await call(admin, 'POST', `/api/fees/payments/${online.paymentId}/reverse`, { kind: 'refunded', reason: 'Paid twice', refundMethod: 'upi', refundReference: 'rfnd_1' })).status).toBe(200);
    expect((await record()).duplicate).toBe(true);
    expect((await invoice(inv.id)).paidPaise).toBe(0);
  });
});

describe('fixes in the fee books', () => {
  it('a smaller concession on a paid bill leaves it owed', async () => {
    const inv = await openInvoice();
    const full = await invoice(inv.id);
    await call(admin, 'POST', `/api/fees/invoices/${inv.id}/discount`, { amountPaise: 1000, reason: 'Sibling' });
    await call(admin, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: full.balancePaise - 1000, method: 'cash' });
    expect((await invoice(inv.id)).status).toBe('paid');
    const less = await call(admin, 'POST', `/api/fees/invoices/${inv.id}/discount`, { amountPaise: 0, reason: 'Given in error' });
    expect(less.body.balancePaise).toBe(1000);
    expect(less.body.status).not.toBe('paid');
  });

  it('a cancelled bill leaves the totals and can be raised again', async () => {
    const inv = await openInvoice();
    const full = await invoice(inv.id);
    const q = `/api/fees/invoices?period=${encodeURIComponent(full.periodLabel)}`;
    const before = (await call(admin, 'GET', q)).body.totals.billedPaise;
    expect((await call(admin, 'POST', `/api/fees/invoices/${inv.id}/cancel`, { reason: 'Wrong class' })).status).toBe(200);
    expect((await call(admin, 'GET', q)).body.totals.billedPaise).toBe(before - full.totalPaise);
    const register = (await call(admin, 'GET', `/api/reports/adjustments?from=2000-01-01&to=2999-12-31`)).body;
    expect(register.items.find((i: any) => i.kind === 'Cancelled bill' && i.ref === full.number)).toMatchObject({ reason: 'Wrong class' });
    const again = await call(admin, 'POST', '/api/fees/invoices/generate', { periodLabel: full.periodLabel, issueDate: full.issueDate, dueDate: full.dueDate, frequencies: ['monthly', 'quarterly', 'annual', 'one_time'] });
    expect(again.status).toBe(200);
    expect((await owner.sql`select 1 from invoices where student_id = ${full.studentId} and period_label = ${full.periodLabel} and status <> 'cancelled'`)).toHaveLength(1);
  });

  it('counts a payment on the school\'s date, not the server\'s', async () => {
    const inv = await openInvoice();
    // 20:00 UTC on 1 January is already 2 January in India.
    const p = await call(admin, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: 700, method: 'cash', paidAt: '2020-01-01T20:00:00.000Z' });
    expect(p.status).toBe(201);
    const day = (await call(admin, 'GET', '/api/reports/collection?from=2020-01-02&to=2020-01-02')).body;
    expect(day.total.amountPaise).toBe(700);
    expect(day.daily[0].amountPaise).toBe(700);
    expect((await call(admin, 'GET', '/api/fees/payments?from=2020-01-02&to=2020-01-02')).body.total).toBe(1);
    expect((await call(admin, 'GET', '/api/fees/payments?from=2020-01-01&to=2020-01-01')).body.total).toBe(0);
    expect((await call(admin, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: 100, method: 'cash', paidAt: '2999-01-01T00:00:00.000Z' })).status).toBe(400);
  });
});

describe('expenses, income and reports', () => {
  it('adds, lists and cancels entries, and the day book follows', async () => {
    const base = { entryDate: today(), method: 'bank_transfer' };
    const salary = await call(admin, 'POST', '/api/accounts/entries', { ...base, kind: 'expense', category: 'Salary', amountPaise: 2500000, party: '=R. Sharma' });
    expect(salary.status).toBe(201);
    expect(salary.body.voucherNo).toMatch(/^EXP-\d{4}-00001$/);
    const gift = await call(admin, 'POST', '/api/accounts/entries', { ...base, kind: 'income', category: 'Donation', amountPaise: 100000 });
    expect(gift.body.voucherNo).toMatch(/^INC-/);
    expect((await call(admin, 'POST', '/api/accounts/entries', { ...base, entryDate: '2999-01-01', kind: 'income', category: 'Donation', amountPaise: 100000 })).status).toBe(400);
    const list = (await call(admin, 'GET', '/api/accounts/entries')).body;
    expect(list).toMatchObject({ incomePaise: 100000, expensePaise: 2500000 });
    // A name that a spreadsheet would run as a formula is written as text.
    expect((await call(admin, 'GET', '/api/reports/day-book?format=csv')).raw).toContain("'=R. Sharma");
    expect((await call(admin, 'POST', `/api/accounts/entries/${gift.body.id}/cancel`, { reason: 'Entered twice' })).status).toBe(200);
    const book = (await call(admin, 'GET', '/api/reports/day-book')).body;
    expect(book.byLedger.map((l: any) => l.name)).not.toContain('Donation');
    expect(book.byLedger.find((l: any) => l.name === 'Salary').outPaise).toBe(2500000);
    expect(book.total.netPaise).toBe(book.total.inPaise - book.total.outPaise);
  });

  it('answers every report, only to those allowed, one school at a time', async () => {
    for (const path of ['day-book', 'fee-heads?from=2000-01-01', 'ageing', 'adjustments']) {
      const sep = path.includes('?') ? '&' : '?';
      expect((await call(admin, 'GET', `/api/reports/${path}`)).status).toBe(200);
      expect((await call(admin, 'GET', `/api/reports/${path}${sep}format=csv`)).headers['content-type']).toContain('text/csv');
      expect((await call(teacher, 'GET', `/api/reports/${path}`)).status).toBe(403);
      expect((await call(await parentLogin(), 'GET', `/api/reports/${path}`)).status).toBe(403);
    }
    const ageing = (await call(admin, 'GET', '/api/reports/ageing')).body;
    const t = ageing.total;
    expect(t.notDuePaise + t.d30Paise + t.d60Paise + t.d90Paise + t.olderPaise).toBe(t.totalPaise);
    const [other] = await owner.sql<{ id: string }[]>`select u.id from users u join roles r on r.id = u.role_id join schools s on s.id = u.school_id
      where r.key = 'school_admin' and u.status = 'active' and s.status = 'active' and s.id <> ${kvp} limit 1`;
    const outsider = (await getApp()).jwt.sign({ sub: other!.id });
    const [mine] = await owner.sql<{ id: string }[]>`select id from students where school_id = ${kvp} limit 1`;
    expect((await call(outsider, 'GET', `/api/reports/student-ledger?studentId=${mine!.id}`)).status).toBe(404);
    expect((await call(outsider, 'GET', '/api/accounts/entries?from=2000-01-01')).body.items).toHaveLength(0);
  });
});

describe('the platform\'s books', () => {
  const body = () => ({ plan: 'standard', cycle: 'yearly', students: 100, amountPaise: 1180000, method: 'cheque', reference: '000123', paidOn: today() });

  it('records an offline plan payment once and extends the school', async () => {
    expect((await call(admin, 'POST', `/api/platform/schools/${kvp}/payments`, body())).status).toBe(403);
    expect((await call(platform, 'POST', `/api/platform/schools/${kvp}/payments`, { ...body(), reference: '' })).status).toBe(400);
    const r = await call(platform, 'POST', `/api/platform/schools/${kvp}/payments`, body());
    expect(r.status).toBe(201);
    expect(r.body.paidUntil > today()).toBe(true);
    expect((await call(platform, 'POST', `/api/platform/schools/${kvp}/payments`, body())).status).toBe(409);
    const books = (await call(platform, 'GET', '/api/platform/accounts')).body;
    const mine = books.items.find((i: any) => i.reference === '000123');
    expect(mine).toMatchObject({ amountPaise: 1180000, mode: 'cheque', test: false, invoiceNo: null });
    expect(mine.basePaise + mine.gstPaise).toBe(1180000);
    expect(books.total.amountPaise).toBeGreaterThanOrEqual(1180000);
    expect(books.withoutInvoice).toBeGreaterThanOrEqual(1);
  });

  it('raises the missing tax invoices and lists them for GST', async () => {
    expect((await call(platform, 'POST', '/api/platform/accounts/invoices/issue-missing')).status).toBe(400);
    await call(platform, 'PUT', '/api/platform/billing-profile', { name: 'Ethersoftex Pvt Ltd', gstin: '09ABCDE1234F1Z5', state: 'Uttar Pradesh', address: 'Varanasi' });
    expect((await call(platform, 'POST', '/api/platform/accounts/invoices/issue-missing')).body.issued).toBeGreaterThanOrEqual(1);
    expect((await call(platform, 'POST', '/api/platform/accounts/invoices/issue-missing')).body.issued).toBe(0);
    const gst = (await call(platform, 'GET', '/api/platform/accounts/gst')).body;
    expect(gst.total.basePaise + gst.total.cgstPaise + gst.total.sgstPaise + gst.total.igstPaise).toBe(gst.total.totalPaise);
    const app = await getApp();
    const pdf = await app.inject({ method: 'GET', url: `/api/platform/accounts/invoices/${gst.items[0].id}.pdf`, headers: { authorization: `Bearer ${platform}` } });
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    expect((await call(admin, 'GET', '/api/platform/accounts/gst')).status).toBe(403);
    expect((await call(platform, 'GET', '/api/platform/accounts/renewals')).status).toBe(200);
  });
});

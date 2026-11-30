import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { autoBill } from '../src/modules/fees/autobill.js';
import { concessionFor } from '../src/modules/fees/fees.service.js';
import { call, closeApp, getApp, login, ownerDb } from './helpers.js';

const owner = ownerDb();
let admin: string;
let teacher: string;
let kvp: string;
let pupil: { id: string; classId: string; admissionNo: string };
let head: string;
const made: string[] = [];

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  teacher = await login('teacher@kvp.school');
  kvp = (await owner.sql<{ id: string }[]>`select id from schools where name like 'Kashi%'`)[0]!.id;
  pupil = (await owner.sql<typeof pupil[]>`select st.id, st.class_id, st.admission_no from students st join guardians g on g.student_id = st.id join users u on u.id = g.user_id
    where st.school_id = ${kvp} and u.phone = '+919876500001' order by st.admission_no limit 1`)[0]!;
  head = (await call(admin, 'POST', '/api/fees/heads', { name: 'Bus fee', code: 'BUS_T', frequency: 'monthly' })).body.id;
});
afterAll(async () => {
  const labels = ['Test run', 'Previous dues', 'Admission fee', ...made];
  await owner.sql`delete from payments where invoice_id in (select id from invoices where school_id = ${kvp} and period_label in ${owner.sql(labels)})`;
  await owner.sql`delete from invoices where school_id = ${kvp} and period_label in ${owner.sql(labels)}`;
  await owner.sql`delete from student_fees`;
  await owner.sql`delete from student_concessions`;
  await owner.sql`delete from fee_heads where id = ${head}`;
  await owner.sql`delete from settings where school_id = ${kvp} and key like 'fees.auto%'`;
  await owner.sql`delete from outbox where kind = 'fees.autobill'`;
  await owner.close();
  await closeApp();
});

const bill = async (label: string, studentId = pupil.id) => (await owner.sql<{ id: string; subtotalPaise: number; discountPaise: number; status: string }[]>`
  select id, subtotal_paise, discount_paise, status from invoices where student_id = ${studentId} and period_label = ${label} and status <> 'cancelled'`)[0]!;
const run = (label: string) => call(admin, 'POST', '/api/fees/invoices/generate', { periodLabel: label, issueDate: '2026-12-01', dueDate: '2026-12-15', frequencies: ['monthly'], classIds: [pupil.classId] });

describe('standing concessions', () => {
  it('never take off more than what they apply to', () => {
    const lines = [{ feeHeadId: 'a', name: 'Tuition', amountPaise: 1000 }, { feeHeadId: 'b', name: 'Bus', amountPaise: 500 }];
    expect(concessionFor(lines, [{ feeHeadId: 'a', kind: 'percent', value: 50, reason: 'Sibling' }])).toEqual({ paise: 500, reason: 'Sibling' });
    expect(concessionFor(lines, [{ feeHeadId: 'b', kind: 'flat', value: 9999, reason: 'Staff' }]).paise).toBe(500);
    expect(concessionFor(lines, [{ feeHeadId: null, kind: 'percent', value: 100, reason: 'RTE' }, { feeHeadId: 'b', kind: 'flat', value: 500, reason: 'x' }]).paise).toBe(1500);
    expect(concessionFor(lines, [{ feeHeadId: 'z', kind: 'flat', value: 100, reason: 'none' }])).toEqual({ paise: 0, reason: '' });
  });
});

describe('fees of one student', () => {
  it('adds their own fee and takes off their concession, and no one else\'s', async () => {
    expect((await call(teacher, 'PUT', `/api/fees/students/${pupil.id}/extras`, { feeHeadId: head, amountPaise: 80000 })).status).toBe(403);
    expect((await call(admin, 'PUT', `/api/fees/students/${pupil.id}/extras`, { feeHeadId: head, amountPaise: 80000 })).status).toBe(200);
    expect((await call(admin, 'POST', `/api/fees/students/${pupil.id}/concessions`, { kind: 'percent', value: 150, reason: 'Too much' })).status).toBe(400);
    expect((await call(admin, 'POST', `/api/fees/students/${pupil.id}/concessions`, { feeHeadId: head, kind: 'percent', value: 25, reason: 'Sibling' })).status).toBe(201);
    expect((await run('Test run')).status).toBe(200);
    const mine = await bill('Test run');
    const [other] = await owner.sql<{ id: string }[]>`select id from students where class_id = ${pupil.classId} and status = 'active' and id <> ${pupil.id} limit 1`;
    const theirs = await bill('Test run', other!.id);
    expect(mine.subtotalPaise - theirs.subtotalPaise).toBe(80000);
    expect(mine.discountPaise).toBe(20000);
    expect(theirs.discountPaise).toBe(0);
    expect((await run('Test run')).body.created).toBe(0);
  });

  it('bills one student alone, and brings in old dues only when every row is right', async () => {
    const charge = () => call(admin, 'POST', `/api/fees/students/${pupil.id}/charges`, { description: 'Admission fee', amountPaise: 500000, dueDate: '2026-12-20' });
    expect((await charge()).status).toBe(201);
    expect((await charge()).status).toBe(409);
    const bad = await call(admin, 'POST', '/api/fees/old-dues/import', { csv: `admission_no,amount\n${pupil.admissionNo},"1,250.50"\nNOPE,10`, dueDate: '2026-12-20' });
    expect(bad.body).toMatchObject({ created: 0, valid: 1 });
    expect(bad.body.errors[0]).toMatchObject({ row: 3 });
    const good = await call(admin, 'POST', '/api/fees/old-dues/import', { csv: `admission_no,amount\n${pupil.admissionNo},"1,250.50"`, dueDate: '2026-12-20' });
    expect(good.body).toMatchObject({ created: 1, totalPaise: 125050 });
    expect((await bill('Previous dues')).subtotalPaise).toBe(125050);
  });

  it('takes one payment for the family, oldest bill first, on one receipt', async () => {
    const info = (await call(admin, 'GET', `/api/fees/students/${pupil.id}`)).body;
    expect(info.family.length).toBeGreaterThan(1);
    const sibling = info.family.find((m: any) => m.id !== pupil.id);
    await call(admin, 'POST', `/api/fees/students/${sibling.id}/charges`, { description: 'Admission fee', amountPaise: 100000, dueDate: '2026-12-25' });
    const a = await bill('Previous dues');
    const b = await bill('Admission fee', sibling.id);
    const pay = (invoiceIds: string[], amountPaise: number) => call(admin, 'POST', '/api/fees/collect', { invoiceIds, amountPaise, method: 'cash' });
    const [stranger] = await owner.sql<{ id: string }[]>`select i.id from invoices i where i.school_id = ${kvp} and i.status in ('due','overdue')
      and i.student_id not in ${owner.sql(info.family.map((m: any) => m.id))} limit 1`;
    expect((await pay([a.id, stranger!.id], 1000)).status).toBe(400);
    expect((await pay([a.id, b.id], 125050 + 100000 + 1)).status).toBe(400);
    const done = await pay([b.id, a.id], 125050 + 40000);
    expect(done.status).toBe(201);
    expect(done.body.payments.map((p: any) => p.amountPaise)).toEqual([125050, 40000]);
    expect((await bill('Previous dues')).status).toBe('paid');
    expect((await bill('Admission fee', sibling.id)).status).toBe('partial');
    const app = await getApp();
    const pdf = await app.inject({ method: 'GET', url: `/api/fees/batches/${done.body.batchId}/receipt.pdf`, headers: { authorization: `Bearer ${admin}` } });
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('makes the month\'s bills by itself, once', async () => {
    const [year] = await owner.sql<{ startsOn: string; endsOn: string }[]>`select starts_on::text as starts_on, ends_on::text as ends_on from academic_years where school_id = ${kvp} and is_current`;
    // The last month of the school year has no bills in the demo data.
    const day = `${year!.endsOn.slice(0, 7)}-05`;
    const label = `${new Date(`${day}T00:00:00Z`).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${day.slice(0, 4)}`;
    made.push(label);
    const app = await getApp();
    const tick = () => app.deps.db.tenant({ schoolId: kvp, userId: null }, (tx) => autoBill(tx, kvp, day));
    expect(await tick()).toBeNull();
    await call(admin, 'PUT', '/api/settings', { values: { 'fees.auto_bill_day': 10 } });
    expect(await tick()).toBeNull();
    await call(admin, 'PUT', '/api/settings', { values: { 'fees.auto_bill_day': 1 } });
    expect((await tick())!.created).toBeGreaterThan(100);
    expect(await tick()).toBeNull();
    expect(await bill(label)).toBeDefined();
  });
});

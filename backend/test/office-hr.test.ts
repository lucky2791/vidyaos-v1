import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, ownerDb, parentLogin } from './helpers.js';

const owner = ownerDb();
const inDays = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + n * 86_400_000));

describe('front office and petty cash', () => {
  let admin: string, teacher: string, accountant: string, other: string, parent: string;
  beforeAll(async () => {
    admin = await login('admin@kvp.school'); teacher = await login('teacher@kvp.school'); accountant = await login('accounts@kvp.school');
    other = await login('admin@gvc.school'); parent = await parentLogin();
    for (const t of ['call_logs', 'found_items', 'lost_reports', 'petty_cash', 'vehicle_logs']) await owner.sql`delete from ${owner.sql(t)}`;
  });
  afterAll(closeApp);

  it('keeps these registers to the right people', async () => {
    expect((await call(teacher, 'GET', '/api/office/calls')).status).toBe(403);
    expect((await call(accountant, 'GET', '/api/office/petty-cash')).status).toBe(403);
    expect((await call(parent, 'GET', '/api/office/calls')).status).toBe(403);
  });

  it('counts the day\'s calls', async () => {
    await call(admin, 'POST', '/api/office/calls', { caller: 'Rakesh Sharma', purpose: 'fees', status: 'done' });
    await call(admin, 'POST', '/api/office/calls', { caller: 'New caller', purpose: 'admission', status: 'lead' });
    await call(admin, 'POST', '/api/office/calls', { caller: '+91 63920', purpose: 'other', status: 'missed' });
    expect((await call(admin, 'POST', '/api/office/calls', { caller: 'x', purpose: 'bogus' })).status).toBe(400);
    expect((await call(admin, 'GET', '/api/office/calls')).body).toMatchObject({ calls: 3, missed: 1, leads: 1 });
    expect((await call(other, 'GET', '/api/office/calls')).body.calls).toBe(0);
  });

  it('matches found items with lost reports and closes them once collected', async () => {
    const found = (await call(admin, 'POST', '/api/office/found', { description: 'Blue sweater size 32 name tag Ira', place: 'Room 204' })).body;
    await call(admin, 'POST', '/api/office/found', { description: 'Wrist watch Titan', place: 'Sports ground' });
    await call(admin, 'POST', '/api/office/lost', { description: 'Lost sweater, blue colour', reporter: 'Mrs Yadav', phone: '9876500009' });
    const list = (await call(admin, 'GET', '/api/office/found')).body;
    expect(list.matches).toHaveLength(1);
    expect(list.matches[0]).toMatchObject({ foundId: found.id, reporter: 'Mrs Yadav' });
    expect((await call(admin, 'POST', `/api/office/found/${found.id}/status`, { status: 'claimed' })).status).toBe(400);
    expect((await call(admin, 'POST', `/api/office/found/${found.id}/status`, { status: 'claimed', claimedBy: 'Mrs Yadav' })).status).toBe(200);
    expect((await call(admin, 'POST', `/api/office/found/${found.id}/status`, { status: 'owner_told' })).status).toBe(404);
    expect((await call(admin, 'GET', '/api/office/found')).body.matches).toHaveLength(0);
  });

  it('keeps petty cash within its limit, with a bill for every spend', async () => {
    const add = (b: object) => call(admin, 'POST', '/api/office/petty-cash', b);
    expect((await add({ kind: 'spend', head: 'Admin', amountPaise: 18000, billRef: 'B1' })).status).toBe(400);
    expect((await add({ kind: 'topup', head: 'Bank', amountPaise: 1_000_000 })).status).toBe(201);
    expect((await add({ kind: 'topup', head: 'Bank', amountPaise: 600_000 })).status).toBe(400);
    expect((await add({ kind: 'spend', head: 'Courier', amountPaise: 18000 })).status).toBe(400);
    expect((await add({ kind: 'spend', head: 'Courier', amountPaise: 18000, billRef: 'DT-77' })).body.balancePaise).toBe(982_000);
    expect((await add({ kind: 'spend', head: 'Big', amountPaise: 1_400_000, billRef: 'X' })).status).toBe(400);
    expect((await call(admin, 'GET', '/api/office/petty-cash')).body).toMatchObject({ balancePaise: 982_000, spentThisMonthPaise: 18_000, low: false, entriesThisMonth: 2 });
    expect((await call(other, 'GET', '/api/office/petty-cash')).body.balancePaise).toBe(0);
  });

  it('works out mileage and the next service, and refuses a backward odometer', async () => {
    const add = (b: object) => call(admin, 'POST', '/api/transport/fuel', { vehicleNo: 'up32 kt 4471', ...b });
    expect((await add({ kind: 'fuel', odometerKm: 1000, litres: 50, amountPaise: 480_000 })).status).toBe(201);
    expect((await add({ kind: 'fuel', odometerKm: 1205, litres: 50, amountPaise: 480_000 })).status).toBe(201);
    expect((await add({ kind: 'service', odometerKm: 1210, amountPaise: 420_000 })).status).toBe(201);
    expect((await add({ kind: 'fuel', odometerKm: 900, litres: 10, amountPaise: 1 })).status).toBe(400);
    expect((await add({ kind: 'fuel', odometerKm: 1300, amountPaise: 1 })).status).toBe(400);
    const v = (await call(admin, 'GET', '/api/transport/fuel?vehicleNo=UP32%20KT%204471')).body;
    expect(v).toMatchObject({ odometerKm: 1210, kmPerLitre: 4.1, costPerKmPaise: 2341, nextServiceInKm: 10_000 });
    expect((await call(teacher, 'GET', '/api/transport/fuel?vehicleNo=UP32KT4471')).status).toBe(403);
  });
});

describe('staff documents, appraisals, claims and training', () => {
  let admin: string, teacher: string, other: string, teacherId: string;
  beforeAll(async () => {
    admin = await login('admin@kvp.school'); teacher = await login('teacher@kvp.school'); other = await login('admin@gvc.school');
    teacherId = (await owner.sql<{ id: string }[]>`select u.id from users u join schools s on s.id = u.school_id where u.email = 'teacher@kvp.school' and s.name like 'Kashi%'`)[0]!.id;
    for (const t of ['staff_documents', 'appraisals', 'expense_claims', 'training_records']) await owner.sql`delete from ${owner.sql(t)}`;
  });
  afterAll(async () => { await owner.close(); await closeApp(); });

  it('sorts documents by expiry and names who is blocked', async () => {
    const add = (kind: string, d: number) => call(admin, 'POST', '/api/hr/documents', { userId: teacherId, kind, expiresOn: inDays(d) });
    await add('Police verification', -5); await add('Medical fitness', 20); await add('Contract', 70); await add('Licence', 400);
    const r = (await call(admin, 'GET', '/api/hr/documents')).body;
    expect(r).toMatchObject({ expired: 1, soon: 1, later: 1 });
    expect(r.items.map((i: any) => i.kind)).toEqual(['Police verification', 'Medical fitness', 'Contract']);
    expect(r.blocked).toHaveLength(1);
    expect((await call(admin, 'POST', '/api/hr/documents/remind')).body.reminded).toBe(1);
    expect((await call(teacher, 'GET', '/api/hr/documents')).status).toBe(403);
    expect((await call(other, 'GET', '/api/hr/documents')).body.items).toEqual([]);
    expect((await call(other, 'POST', '/api/hr/documents', { userId: teacherId, kind: 'Licence' })).status).toBe(404);
  });

  it('takes an appraisal from draft to signed with the teacher\'s comment in between', async () => {
    const goals = [{ title: 'PT-2 Maths ≥ 75%', rating: 3 }, { title: 'Lesson plans on time', rating: 5 }];
    const draft = (await call(admin, 'PUT', '/api/hr/appraisals', { userId: teacherId, period: 'Mid-year 2026-27', goals })).body;
    expect(draft).toMatchObject({ status: 'draft', overall: 4 });
    expect((await call(teacher, 'GET', '/api/hr/appraisals/me')).body).toEqual([]);
    expect((await call(teacher, 'POST', `/api/hr/appraisals/${draft.id}/comment`, { comment: 'Thanks' })).status).toBe(404);
    expect((await call(admin, 'POST', `/api/hr/appraisals/${draft.id}/share`)).status).toBe(200);
    expect((await call(admin, 'POST', `/api/hr/appraisals/${draft.id}/share`)).status).toBe(409);
    expect((await call(admin, 'PUT', '/api/hr/appraisals', { userId: teacherId, period: 'Mid-year 2026-27', goals })).status).toBe(409);
    expect((await call(teacher, 'GET', '/api/hr/appraisals/me')).body).toHaveLength(1);
    expect((await call(teacher, 'POST', `/api/hr/appraisals/${draft.id}/comment`, { comment: 'Agreed, thank you' })).body.teacherComment).toBe('Agreed, thank you');
    expect((await call(teacher, 'POST', `/api/hr/appraisals/${draft.id}/sign`)).status).toBe(403);
    expect((await call(admin, 'POST', `/api/hr/appraisals/${draft.id}/sign`)).body.status).toBe('signed');
  });

  it('flags an over-limit travel claim, and nobody approves their own', async () => {
    const ok = await call(teacher, 'POST', '/api/hr/claims', { kind: 'Local travel', purpose: 'CBSE workshop at SCERT', amountPaise: 28600 });
    expect(ok.body.overLimit).toBe(false);
    expect((await call(teacher, 'POST', '/api/hr/claims', { kind: 'Local travel', purpose: 'Long trip', amountPaise: 90000 })).body.overLimit).toBe(true);
    expect((await call(teacher, 'POST', `/api/hr/claims/${ok.body.id}/decide`, { decision: 'approved' })).status).toBe(403);
    expect((await call(admin, 'GET', '/api/hr/claims')).body).toHaveLength(2);
    expect((await call(admin, 'POST', `/api/hr/claims/${ok.body.id}/decide`, { decision: 'approved' })).body.status).toBe('approved');
    expect((await call(admin, 'POST', `/api/hr/claims/${ok.body.id}/decide`, { decision: 'rejected' })).status).toBe(400);
    expect((await call(teacher, 'GET', '/api/hr/claims/me')).body).toMatchObject({ paidPaise: 28600, pendingPaise: 90000 });
  });

  it('adds up training hours against the CBSE target', async () => {
    await call(teacher, 'POST', '/api/hr/training', { title: 'POCSO & child safety', hours: 0.75, done: true });
    const c = (await call(teacher, 'POST', '/api/hr/training', { title: 'NEP 2020 assessment', hours: 12 })).body;
    expect((await call(teacher, 'GET', '/api/hr/training/me')).body).toMatchObject({ doneHours: 0.75, leftHours: 49.25 });
    expect((await call(teacher, 'POST', `/api/hr/training/${c.id}/complete`)).status).toBe(200);
    expect((await call(teacher, 'POST', `/api/hr/training/${c.id}/complete`)).status).toBe(404);
    expect((await call(teacher, 'GET', '/api/hr/training/me')).body.doneHours).toBe(12.75);
    expect((await call(admin, 'GET', '/api/hr/training/me')).body.doneHours).toBe(0);
  });
});

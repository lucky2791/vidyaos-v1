import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dailySummary } from '../src/modules/accounts/controls.js';
import { call, closeApp, getApp, login, ownerDb, parentLogin } from './helpers.js';

const owner = ownerDb();
let admin: string;
let accounts: string;
let teacher: string;
let kvp: string;
let me: string;
let own: string;
let other: string;

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  accounts = await login('accounts@kvp.school');
  teacher = await login('teacher@kvp.school');
  kvp = (await owner.sql<{ id: string }[]>`select id from schools where name like 'Kashi%'`)[0]!.id;
  me = (await owner.sql<{ id: string }[]>`select id from users where email = 'teacher@kvp.school'`)[0]!.id;
  own = (await owner.sql<{ id: string }[]>`select id from sections where class_teacher_id = ${me} limit 1`)[0]!.id;
  other = (await owner.sql<{ id: string }[]>`select se.id from sections se where se.school_id = ${kvp} and se.class_teacher_id is distinct from ${me}
    and se.id not in (select section_id from timetable_entries where teacher_id = ${me})
    and exists (select 1 from students st where st.section_id = se.id and st.status = 'active') order by se.id limit 1`)[0]!.id;
});
afterAll(async () => {
  for (const t of ['approval_requests', 'cash_closings', 'exam_remarks', 'student_notes', 'substitutions']) await owner.sql`delete from ${owner.sql(t)}`;
  await owner.sql`delete from circulars where audience = 'sections'`;
  await owner.sql`delete from settings where school_id = ${kvp} and key in ('fees.concession_approval', 'fees.reversal_approval', 'reports.daily_summary_email', 'messages.subject_teachers')`;
  await owner.sql`delete from outbox where kind = 'mail' and payload->>'subject' like 'Daily summary%'`;
  await owner.close();
  await closeApp();
});

const set = (values: object) => call(admin, 'PUT', '/api/settings', { values });
const openInvoice = async () => (await call(admin, 'GET', '/api/fees/invoices?status=open&pageSize=100')).body.items.find((i: any) => i.paidPaise === 0);

describe('the owner stays in control of money', () => {
  it('holds a concession and a reversal until an administrator agrees', async () => {
    expect((await set({ 'fees.concession_approval': true, 'fees.reversal_approval': true })).status).toBe(200);
    const inv = await openInvoice();
    const ask = await call(accounts, 'POST', `/api/fees/invoices/${inv.id}/discount`, { amountPaise: 500, reason: 'Hardship' });
    expect(ask.body).toMatchObject({ pending: true, discountPaise: 0 });
    expect((await call(accounts, 'POST', `/api/fees/invoices/${inv.id}/discount`, { amountPaise: 400, reason: 'Again' })).status).toBe(409);
    const [req] = (await call(admin, 'GET', '/api/approvals/fees')).body.items;
    expect((await call(accounts, 'POST', `/api/approvals/fees/${req.id}`, { approve: true })).status).toBe(403);
    expect((await call(admin, 'POST', `/api/approvals/fees/${req.id}`, { approve: true })).status).toBe(200);
    expect((await call(admin, 'GET', `/api/fees/invoices/${inv.id}`)).body.discountPaise).toBe(500);
    expect((await call(admin, 'POST', `/api/approvals/fees/${req.id}`, { approve: true })).status).toBe(409);
    expect((await call(accounts, 'POST', `/api/fees/students/${inv.studentId}/concessions`, { kind: 'percent', value: 10, reason: 'Sibling' })).status).toBe(403);

    const pay = await call(accounts, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: 700, method: 'cash' });
    expect((await call(accounts, 'POST', `/api/fees/payments/${pay.body.paymentId}/reverse`, { kind: 'bounced', reason: 'wrong kind' })).status).toBe(400);
    const held = await call(accounts, 'POST', `/api/fees/payments/${pay.body.paymentId}/reverse`, { kind: 'mistake', reason: 'Wrong child' });
    expect(held.body.pending).toBe(true);
    expect(held.body.invoice.paidPaise).toBe(700);
    const waiting = (await call(admin, 'GET', '/api/approvals/fees')).body.items.find((i: any) => i.status === 'pending');
    await call(admin, 'POST', `/api/approvals/fees/${waiting.id}`, { approve: false, note: 'Check again' });
    expect((await call(admin, 'GET', `/api/fees/invoices/${inv.id}`)).body.paidPaise).toBe(700);
    // An administrator needs no one's leave.
    expect((await call(admin, 'POST', `/api/fees/payments/${pay.body.paymentId}/reverse`, { kind: 'mistake', reason: 'Wrong child' })).body.pending).toBeUndefined();
  });

  it('compares the cash counted with the books, once a day', async () => {
    const before = (await call(accounts, 'GET', '/api/accounts/closings')).body.expectedPaise;
    const inv = await openInvoice();
    await call(accounts, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: 900, method: 'cash' });
    await call(accounts, 'POST', `/api/fees/invoices/${inv.id}/payments`, { amountPaise: 300, method: 'upi' });
    expect((await call(accounts, 'GET', '/api/accounts/closings')).body.expectedPaise).toBe(before + 900);
    const closed = await call(accounts, 'POST', '/api/accounts/closings', { countedPaise: before + 800, note: 'short' });
    expect(closed.body.differencePaise).toBe(-100);
    expect((await call(accounts, 'POST', '/api/accounts/closings', { countedPaise: before + 900 })).status).toBe(409);
    expect((await call(admin, 'GET', '/api/accounts/closings')).body.items[0]).toMatchObject({ countedPaise: before + 800 });
  });

  it('emails yesterday\'s figures when asked', async () => {
    const app = await getApp();
    const run = () => app.deps.db.tenant({ schoolId: kvp, userId: null }, (tx) => dailySummary(tx, kvp, '2026-11-30'));
    expect(await run()).toBe(false);
    await set({ 'reports.daily_summary_email': true });
    expect(await run()).toBe(true);
    const [mail] = await owner.sql<{ payload: any }[]>`select payload from outbox where kind = 'mail' and payload->>'subject' = 'Daily summary 2026-11-29' limit 1`;
    expect(mail!.payload.text).toContain('Fees received');
  });
});

describe('tools for teachers', () => {
  it('lets a class teacher write to their own section\'s parents only', async () => {
    const notice = { sectionId: own, title: 'Bring a water bottle', body: 'From Monday please.' };
    expect((await call(teacher, 'POST', '/api/teacher/notices', { ...notice, sectionId: other })).status).toBe(403);
    const sent = await call(teacher, 'POST', '/api/teacher/notices', notice);
    expect(sent.status).toBe(201);
    const [inSection] = await owner.sql<{ id: string }[]>`select g.user_id as id from guardians g join students st on st.id = g.student_id where st.section_id = ${own} limit 1`;
    const app = await getApp();
    const them = app.jwt.sign({ sub: inSection!.id });
    expect((await call(them, 'GET', `/api/circulars/${sent.body.id}`)).status).toBe(200);
    const [outside] = await owner.sql<{ id: string }[]>`select g.user_id as id from guardians g where g.school_id = ${kvp}
      and g.user_id not in (select g2.user_id from guardians g2 join students st on st.id = g2.student_id where st.section_id = ${own}) limit 1`;
    expect((await call(app.jwt.sign({ sub: outside!.id }), 'GET', `/api/circulars/${sent.body.id}`)).status).toBe(404);
  });

  it('keeps remarks and notes to the class teacher, and never shows notes to parents', async () => {
    const [exam] = await owner.sql<{ id: string }[]>`select id from exams where school_id = ${kvp} limit 1`;
    const rows = (await call(teacher, 'GET', `/api/teacher/exams/${exam!.id}/remarks?sectionId=${own}`)).body;
    const pupil = rows[0].studentId;
    expect((await call(teacher, 'GET', `/api/teacher/exams/${exam!.id}/remarks?sectionId=${other}`)).status).toBe(403);
    expect((await call(teacher, 'PUT', `/api/teacher/exams/${exam!.id}/remarks`, { sectionId: own, remarks: [{ studentId: pupil, remark: 'Reads well' }] })).status).toBe(200);
    expect((await call(teacher, 'GET', `/api/teacher/exams/${exam!.id}/remarks?sectionId=${own}`)).body[0].remark).toBe('Reads well');

    expect((await call(teacher, 'POST', `/api/teacher/students/${pupil}/notes`, { body: 'Needs glasses' })).status).toBe(201);
    expect((await call(admin, 'GET', `/api/teacher/students/${pupil}/notes`)).body[0].body).toBe('Needs glasses');
    const [elsewhere] = await owner.sql<{ id: string }[]>`select id from students where section_id = ${other} limit 1`;
    expect((await call(teacher, 'GET', `/api/teacher/students/${elsewhere!.id}/notes`)).status).toBe(403);
    expect((await call(await parentLogin(), 'GET', `/api/teacher/students/${pupil}/notes`)).status).toBe(403);
  });

  it('lets a substitute mark the covered section, only that day', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const roster = () => call(teacher, 'GET', `/api/attendance/roster?sectionId=${other}`);
    expect((await roster()).status).toBe(404);
    // A period of its own, so the teacher is certainly free in it.
    const [period] = await owner.sql<{ id: string }[]>`insert into timetable_periods (school_id, number, label, starts_at, ends_at) values (${kvp}, 20, 'Test period', '18:00', '18:30') returning id`;
    const cover = await call(admin, 'POST', '/api/teacher/substitutions', { date: today, periodId: period!.id, sectionId: other, teacherId: me });
    expect(cover.status).toBe(201);
    const now = await roster();
    expect(now.status).toBe(200);
    expect(now.body.canEdit).toBe(true);
    expect((await call(teacher, 'GET', '/api/teacher/substitutions')).body.items).toHaveLength(1);
    await call(admin, 'DELETE', `/api/teacher/substitutions/${cover.body.id}`);
    expect((await roster()).status).toBe(404);
    await owner.sql`delete from timetable_periods where id = ${period!.id}`;
  });

  it('opens parent conversations to subject teachers only when the school says so', async () => {
    const [taught] = await owner.sql<{ id: string }[]>`select st.id from students st where st.section_id in
      (select section_id from timetable_entries where teacher_id = ${me}) and st.section_id <> ${own} and st.status = 'active' limit 1`;
    if (!taught) return;
    const open = () => call(teacher, 'GET', `/api/messages/students/${taught.id}`);
    expect((await open()).status).toBe(404);
    await set({ 'messages.subject_teachers': true });
    expect((await open()).status).toBe(200);
  });
});

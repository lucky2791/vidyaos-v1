import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, ownerDb, parentLogin } from './helpers.js';
import { addDays, sentimentOf } from '../src/modules/leader/leader.routes.js';

const owner = ownerDb();
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

describe('sentiment rules', () => {
  it('reads the rating first and lets the words nudge it', () => {
    expect(sentimentOf(5, '')).toBe('positive');
    expect(sentimentOf(1, '')).toBe('negative');
    expect(sentimentOf(3, '')).toBe('neutral');
    expect(sentimentOf(3, 'The bus was late again and the seats are dirty')).toBe('negative');
    expect(sentimentOf(3, 'Thank you, very helpful')).toBe('positive');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
});

describe('leadership: compliance, sentiment and the board pack', () => {
  let admin: string, teacher: string, other: string, parent: string, child: any;

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    for (const t of ['compliance_items', 'feedback_entries', 'staff_documents']) await owner.sql`delete from ${owner.sql(t)}`;
    const [u] = await owner.sql`select id, school_id from users where email = 'teacher@kvp.school'`;
    await owner.sql`insert into staff_documents (school_id, user_id, kind, expires_on) values (${u!.schoolId}, ${u!.id}, 'Police verification', ${addDays(today, -3)})`;
  });
  afterAll(async () => { await owner.close(); await closeApp(); });

  it('is for school leaders only', async () => {
    expect((await call(teacher, 'GET', '/api/leader/compliance')).status).toBe(403);
    expect((await call(parent, 'GET', '/api/leader/sentiment')).status).toBe(403);
    expect((await call(teacher, 'POST', '/api/leader/compliance', { title: 'Fire audit', category: 'safety', dueOn: today })).status).toBe(403);
  });

  it('sorts items into done, overdue, due soon and later, and ticks them off once', async () => {
    const add = (title: string, dueOn: string) => call(admin, 'POST', '/api/leader/compliance', { title, category: 'safety', dueOn });
    const a = (await add('Fire safety audit', addDays(today, -5))).body;
    await add('CBSE affiliation return', addDays(today, 10));
    await add('Water tank cleaning', addDays(today, 90));
    const b = (await add('POCSO training record', addDays(today, 2))).body;
    expect((await call(admin, 'POST', `/api/leader/compliance/${b.id}/done`)).body).toMatchObject({ ok: true, doneOn: today });
    expect((await call(admin, 'POST', `/api/leader/compliance/${b.id}/done`)).status).toBe(409);
    expect((await call(admin, 'POST', '/api/leader/compliance/00000000-0000-4000-8000-000000000000/done')).status).toBe(404);

    const r = (await call(admin, 'GET', '/api/leader/compliance')).body;
    expect(r).toMatchObject({ done: 1, overdue: 1, soon: 1, upcoming: 1, percentDone: 25 });
    expect(r.items.find((i: any) => i.id === a.id).status).toBe('overdue');
    expect(r.signals.find((s: any) => s.key === 'staff_docs_expired')).toMatchObject({ count: 1, bad: true });
    expect(r.signals.map((s: any) => s.key)).toContain('cpd_behind');
    expect((await call(other, 'GET', '/api/leader/compliance')).body.items).toEqual([]);
  });

  it('turns a parent\'s rating and comment into a sentiment, by area', async () => {
    const ok = await call(parent, 'POST', '/api/parent/feedback', { category: 'transport', rating: 3, body: 'The bus was late again', studentId: child.id });
    expect(ok.status).toBe(201);
    expect(ok.body.sentiment).toBe('negative');
    await call(parent, 'POST', '/api/parent/feedback', { category: 'teaching', rating: 5, body: 'Very helpful teachers' });
    await call(admin, 'POST', '/api/leader/feedback', { category: 'canteen', rating: 2, body: 'Food was cold' });
    expect((await call(parent, 'POST', '/api/parent/feedback', { category: 'fees', rating: 6 })).status).toBe(400);
    // A parent cannot attach feedback to somebody else's child.
    expect((await call(parent, 'POST', '/api/parent/feedback', { category: 'fees', rating: 4, studentId: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);

    const s = (await call(admin, 'GET', '/api/leader/sentiment?days=30')).body;
    expect(s.total).toBe(3);
    expect(s.split).toMatchObject({ positive: 33, negative: 67 });
    expect(s.byCategory[0].negativePercent).toBe(100);
    expect(s.recentNegative.length).toBe(2);
    expect((await call(other, 'GET', '/api/leader/sentiment')).body.total).toBe(0);
  });

  it('shows the board numbers and prints a watermarked PDF that is traced in the audit log', async () => {
    const d = (await call(admin, 'GET', '/api/leader/board')).body;
    expect(d.students.active).toBeGreaterThan(0);
    expect(d.compliance).toMatchObject({ overdue: 1 });
    expect(d.sentiment.total).toBe(3);
    const pdf = await call(admin, 'GET', '/api/leader/board?format=pdf');
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect((await call(teacher, 'GET', '/api/leader/board?format=pdf')).status).toBe(403);
    const [log] = await owner.sql`select count(*)::int n from audit_log where action = 'leader.board_pack_printed'`;
    expect(log!.n).toBe(1);
  });
});

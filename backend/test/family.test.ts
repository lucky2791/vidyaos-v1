import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, ownerDb, parentLogin } from './helpers.js';
import { CAREER_QUESTIONS, careerScores, checkAnswers, dueInDays, nextBox } from '../src/modules/family/family.routes.js';
import { addDays } from '../src/modules/leader/leader.routes.js';

const owner = ownerDb();
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

describe('family hub rules', () => {
  it('scores the career quiz by area', () => {
    const answers = CAREER_QUESTIONS.map((q) => (q.area === 'analytical' ? 4 : q.area === 'business' ? 3 : 1));
    const r = careerScores(answers);
    expect(r.scores).toEqual({ analytical: 12, creative: 3, social: 3, business: 9 });
    expect(r.top).toEqual(['analytical', 'business']);
  });
  it('moves a flashcard up a box when known and back to the first when not', () => {
    expect(nextBox(1, true)).toBe(2);
    expect(nextBox(5, true)).toBe(5);
    expect(nextBox(4, false)).toBe(1);
    expect([1, 2, 3, 4, 5].map(dueInDays)).toEqual([1, 2, 4, 8, 16]);
  });
  it('checks survey answers against the questions', () => {
    const qs: any[] = [{ id: 'a', text: 'How are we?', type: 'rating' }, { id: 'b', text: 'Best part?', type: 'choice', options: ['Teaching', 'Sports'] }, { id: 'c', text: 'Anything else?', type: 'text' }];
    expect(checkAnswers(qs, { a: 4, b: 'Sports' })).toEqual({ a: 4, b: 'Sports' });
    expect(() => checkAnswers(qs, { a: 9, b: 'Sports' })).toThrow();
    expect(() => checkAnswers(qs, { a: 4, b: 'Canteen' })).toThrow();
  });
});

describe('family hub', () => {
  let admin: string, teacher: string, other: string, parent: string, child: any, classId: string, schoolId: string;

  beforeAll(async () => {
    admin = await login('admin@kvp.school'); teacher = await login('teacher@kvp.school'); other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    for (const t of ['career_results', 'surveys', 'scholarship_applications', 'store_orders', 'flashcards', 'ebooks', 'house_points', 'house_members', 'houses', 'club_members', 'clubs', 'store_items']) {
      await owner.sql`delete from ${owner.sql(t)}`;
    }
    const [st] = await owner.sql`select class_id, school_id from students where id = ${child.id}`;
    classId = st!.classId; schoolId = st!.schoolId;
  });
  afterAll(async () => { await owner.close(); await closeApp(); });

  it('shows a child\'s house, points and clubs from the sports desk', async () => {
    const [h] = await owner.sql`insert into houses (school_id, name) values (${schoolId}, 'Ganga') returning id`;
    await owner.sql`insert into house_members (student_id, school_id, house_id) values (${child.id}, ${schoolId}, ${h!.id})`;
    await owner.sql`insert into house_points (school_id, house_id, student_id, points, reason, event) values (${schoolId}, ${h!.id}, ${child.id}, 25, '1st in event', '100 m race')`;
    await owner.sql`insert into house_points (school_id, house_id, points, reason) values (${schoolId}, ${h!.id}, 10, 'Clean class')`;
    const [c] = await owner.sql`insert into clubs (school_id, name, schedule) values (${schoolId}, 'Chess', 'Fri 3:30') returning id`;
    await owner.sql`insert into club_members (club_id, student_id, school_id) values (${c!.id}, ${child.id}, ${schoolId})`;
    const a = (await call(parent, 'GET', `/api/parent/children/${child.id}/activities`)).body;
    expect(a.house).toMatchObject({ name: 'Ganga', housePoints: 35, mine: 25 });
    expect(a.clubs[0]).toMatchObject({ name: 'Chess', schedule: 'Fri 3:30' });
    expect(a.awards[0]).toMatchObject({ points: 25, event: '100 m race' });
    expect((await call(parent, 'GET', '/api/parent/children/00000000-0000-4000-8000-000000000000/activities')).status).toBe(404);
  });

  it('runs the career quiz and keeps the last result', async () => {
    const q = (await call(parent, 'GET', `/api/parent/children/${child.id}/career`)).body;
    expect(q.questions.length).toBe(12);
    expect(q.last).toBeNull();
    expect((await call(parent, 'POST', `/api/parent/children/${child.id}/career`, { answers: [1, 2, 3] })).status).toBe(400);
    const answers = CAREER_QUESTIONS.map((x) => (x.area === 'creative' ? 4 : 2));
    const r = await call(parent, 'POST', `/api/parent/children/${child.id}/career`, { answers });
    expect(r.status).toBe(201);
    expect(r.body.top[0]).toMatchObject({ area: 'creative' });
    expect((await call(parent, 'GET', `/api/parent/children/${child.id}/career`)).body.last.top[0].area).toBe('creative');
  });

  it('collects one answer per parent and shows results without names', async () => {
    const questions = [{ id: 'overall', text: 'How happy are you with the school?', type: 'rating' }, { id: 'best', text: 'What do you value most?', type: 'choice', options: ['Teaching', 'Sports', 'Safety'] }, { id: 'more', text: 'Anything else?', type: 'text' }];
    expect((await call(teacher, 'POST', '/api/family/surveys', { title: 'Term survey', closesOn: addDays(today, 5), questions })).status).toBe(403);
    const s = await call(admin, 'POST', '/api/family/surveys', { title: 'Term survey', closesOn: addDays(today, 5), questions });
    expect(s.status).toBe(201);
    const closed = await call(admin, 'POST', '/api/family/surveys', { title: 'Old survey', closesOn: addDays(today, -1), questions });
    const list = (await call(parent, 'GET', '/api/parent/surveys')).body;
    expect(list.map((x: any) => x.title)).toEqual(['Term survey']);
    expect(list[0].answered).toBe(false);
    expect((await call(parent, 'POST', `/api/parent/surveys/${s.body.id}/respond`, { answers: { overall: 9, best: 'Sports' } })).status).toBe(400);
    expect((await call(parent, 'POST', `/api/parent/surveys/${s.body.id}/respond`, { answers: { overall: 4, best: 'Sports', more: 'More sports please' } })).status).toBe(201);
    expect((await call(parent, 'POST', `/api/parent/surveys/${s.body.id}/respond`, { answers: { overall: 5, best: 'Safety' } })).status).toBe(409);
    expect((await call(parent, 'POST', `/api/parent/surveys/${closed.body.id}/respond`, { answers: { overall: 5, best: 'Safety' } })).status).toBe(409);
    expect((await call(parent, 'GET', '/api/parent/surveys')).body[0].answered).toBe(true);
    const res = (await call(admin, 'GET', `/api/family/surveys/${s.body.id}/results`)).body;
    expect(res.responses).toBe(1);
    expect(res.questions[0]).toMatchObject({ average: 4 });
    expect(res.questions[1].counts.find((c: any) => c.option === 'Sports').count).toBe(1);
    expect(res.questions[2].comments).toEqual(['More sports please']);
    expect(JSON.stringify(res)).not.toContain('userId');
    expect((await call(other, 'GET', `/api/family/surveys/${s.body.id}/results`)).status).toBe(404);
  });

  it('takes a scholarship application, decides it once and tells the parent', async () => {
    const mine = `/api/parent/children/${child.id}/scholarship`;
    expect((await call(parent, 'POST', mine, { scheme: 'Merit', reason: 'short' })).status).toBe(400);
    const a = await call(parent, 'POST', mine, { scheme: 'Merit scholarship', reason: 'Strong marks and a single-income family.' });
    expect(a.status).toBe(201);
    expect((await call(parent, 'POST', mine, { scheme: 'Merit scholarship', reason: 'Applying again by mistake.' })).status).toBe(409);
    expect((await call(teacher, 'GET', '/api/family/scholarships')).status).toBe(403);
    expect((await call(admin, 'GET', '/api/family/scholarships')).body.length).toBe(1);
    expect((await call(admin, 'POST', `/api/family/scholarships/${a.body.id}/decide`, { decision: 'approved' })).status).toBe(400);
    expect((await call(admin, 'POST', `/api/family/scholarships/${a.body.id}/decide`, { decision: 'approved', discountPercent: 30, note: 'From next term' })).status).toBe(200);
    expect((await call(admin, 'POST', `/api/family/scholarships/${a.body.id}/decide`, { decision: 'rejected' })).status).toBe(409);
    expect((await call(parent, 'GET', mine)).body[0]).toMatchObject({ status: 'approved', discountPercent: 30, decisionNote: 'From next term' });
    expect((await call(other, 'GET', '/api/family/scholarships?status=all')).body).toEqual([]);
  });

  it('lets a parent order from the school store and takes stock only when packed', async () => {
    const tie = (await call(admin, 'POST', '/api/store/items', { name: 'School tie', stock: 10, reorderLevel: 2 })).body;
    await call(admin, 'POST', '/api/store/items', { name: 'Chalk', stock: 50 });
    expect((await call(parent, 'GET', '/api/parent/store')).body).toEqual([]);
    expect((await call(admin, 'PUT', `/api/store/items/${tie.id}/price`, { pricePaise: 15000, sellable: true })).status).toBe(200);
    const shop = (await call(parent, 'GET', '/api/parent/store')).body;
    expect(shop).toEqual([{ id: tie.id, name: 'School tie', unit: 'pcs', pricePaise: 15000, stock: 10 }]);
    const orders = `/api/parent/children/${child.id}/store-orders`;
    expect((await call(parent, 'POST', orders, { lines: [{ itemId: tie.id, qty: 11 }] })).status).toBe(400);
    const o = await call(parent, 'POST', orders, { lines: [{ itemId: tie.id, qty: 2 }] });
    expect(o.status).toBe(201);
    expect(o.body.totalPaise).toBe(30000);
    expect((await call(parent, 'GET', '/api/parent/store')).body[0].stock).toBe(10);
    expect((await call(teacher, 'GET', '/api/store/orders')).status).toBe(403);
    expect((await call(admin, 'GET', '/api/store/orders')).body[0]).toMatchObject({ status: 'placed', lines: [{ name: 'School tie', qty: 2 }] });
    expect((await call(admin, 'POST', `/api/store/orders/${o.body.id}/ready`)).status).toBe(200);
    expect((await call(admin, 'POST', `/api/store/orders/${o.body.id}/ready`)).status).toBe(409);
    expect((await call(admin, 'GET', '/api/store/items')).body.items.find((i: any) => i.name === 'School tie').stock).toBe(8);
    expect((await call(parent, 'POST', `/api/parent/store-orders/${o.body.id}/cancel`)).status).toBe(404);
    expect((await call(admin, 'POST', `/api/store/orders/${o.body.id}/collected`)).status).toBe(200);
    const second = await call(parent, 'POST', orders, { lines: [{ itemId: tie.id, qty: 1 }] });
    expect((await call(parent, 'POST', `/api/parent/store-orders/${second.body.id}/cancel`)).status).toBe(200);
    expect((await call(parent, 'GET', orders)).body.map((x: any) => x.status).sort()).toEqual(['cancelled', 'collected']);
  });

  it('serves flashcards in boxes: known cards wait longer, missed ones come back tomorrow', async () => {
    expect((await call(parent, 'POST', '/api/family/flashcards', { classId, subject: 'Science', front: 'Unit of force?', back: 'Newton' })).status).toBe(403);
    const card = (await call(teacher, 'POST', '/api/family/flashcards', { classId, subject: 'Science', front: 'Unit of force?', back: 'Newton' })).body;
    await call(teacher, 'POST', '/api/family/flashcards', { classId, subject: 'Maths', front: '7 x 8', back: '56' });
    const subjects = (await call(parent, 'GET', `/api/parent/children/${child.id}/flashcards`)).body;
    expect(subjects.map((s: any) => s.subject).sort()).toEqual(['Maths', 'Science']);
    expect(subjects[0].due).toBe(1);
    const t = (await call(parent, 'GET', `/api/parent/children/${child.id}/flashcards/today?subject=science`)).body;
    expect(t.cards.map((c: any) => c.front)).toEqual(['Unit of force?']);
    const known = await call(parent, 'POST', `/api/parent/children/${child.id}/flashcards/${card.id}/review`, { known: true });
    expect(known.body).toEqual({ box: 2, dueOn: addDays(today, 2) });
    expect((await call(parent, 'GET', `/api/parent/children/${child.id}/flashcards/today?subject=science`)).body.cards).toEqual([]);
    expect((await call(parent, 'POST', `/api/parent/children/${child.id}/flashcards/${card.id}/review`, { known: false })).body).toEqual({ box: 1, dueOn: addDays(today, 1) });
    expect((await call(parent, 'POST', `/api/parent/children/${child.id}/flashcards/00000000-0000-4000-8000-000000000000/review`, { known: true })).status).toBe(404);
    expect((await call(other, 'GET', `/api/family/flashcards?classId=${classId}`)).body).toEqual([]);
  });

  it('lists e-books for the child\'s class and refuses plain http links', async () => {
    expect((await call(teacher, 'POST', '/api/family/ebooks', { title: 'NCERT Science', url: 'https://ncert.nic.in/textbook.php' })).status).toBe(403);
    expect((await call(admin, 'POST', '/api/family/ebooks', { title: 'NCERT Science', url: 'http://ncert.nic.in/x.pdf' })).status).toBe(400);
    expect((await call(admin, 'POST', '/api/family/ebooks', { title: 'NCERT Science', subject: 'Science', classId, url: 'https://ncert.nic.in/textbook.php' })).status).toBe(201);
    const [otherClass] = await owner.sql`select id from classes where school_id = ${schoolId} and id <> ${classId} limit 1`;
    if (otherClass) await call(admin, 'POST', '/api/family/ebooks', { title: 'Another class', classId: otherClass.id, url: 'https://example.org/book' });
    await call(admin, 'POST', '/api/family/ebooks', { title: 'Reading list', url: 'https://example.org/reading' });
    expect((await call(parent, 'GET', `/api/parent/children/${child.id}/ebooks`)).body.map((b: any) => b.title)).toEqual(['Reading list', 'NCERT Science']);
  });
});

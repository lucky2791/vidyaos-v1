import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, ownerDb, parentLogin } from './helpers.js';
import { promotionSuggestion } from '../src/modules/academic/academic.routes.js';

const owner = ownerDb();

describe('promotion rules', () => {
  it('holds back on three failed papers or low attendance, and asks for a review in between', () => {
    expect(promotionSuggestion(0, 95)).toBe('promote');
    expect(promotionSuggestion(0, null)).toBe('promote');
    expect(promotionSuggestion(1, 95)).toBe('review');
    expect(promotionSuggestion(0, 80)).toBe('review');
    expect(promotionSuggestion(3, 95)).toBe('hold');
    expect(promotionSuggestion(0, 70)).toBe('hold');
  });
});

describe('academic desk: remedial groups, observations, promotion and doubts', () => {
  let admin: string, teacher: string, other: string, parent: string, child: any, sectionId: string, teacherId: string, kids: { id: string }[], originalTeacher: string | null;

  beforeAll(async () => {
    admin = await login('admin@kvp.school'); teacher = await login('teacher@kvp.school'); other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    for (const t of ['remedial_groups', 'observations', 'promotion_decisions', 'doubts']) await owner.sql`delete from ${owner.sql(t)}`;
    await owner.sql`delete from exams where name = 'Unit test 1'`;
    const [t] = await owner.sql`select id, school_id from users where email = 'teacher@kvp.school'`;
    teacherId = t!.id;
    const [st] = await owner.sql`select section_id, class_id from students where id = ${child.id}`;
    sectionId = st!.sectionId;
    kids = await owner.sql`select id from students where section_id = ${sectionId} and status = 'active' order by first_name, id limit 3`;
    expect(kids.length).toBe(3);
    // The teacher is not yet this section's teacher: the 403/404 checks below rely on that. Put it back afterwards.
    originalTeacher = (await owner.sql`select class_teacher_id from sections where id = ${sectionId}`)[0]!.classTeacherId;
    await owner.sql`update sections set class_teacher_id = null where id = ${sectionId}`;
    const [yr] = await owner.sql`select id from academic_years where school_id = ${t!.schoolId} and is_current`;
    const [exam] = await owner.sql`insert into exams (school_id, academic_year_id, name, status, published_at) values (${t!.schoolId}, ${yr!.id}, 'Unit test 1', 'published', now()) returning id`;
    const [paper] = await owner.sql`insert into exam_papers (school_id, exam_id, class_id, subject, max_marks) values (${t!.schoolId}, ${exam!.id}, ${st!.classId}, 'Maths', 100) returning id`;
    const marks = [20, 35, 80];
    for (let i = 0; i < 3; i++) await owner.sql`insert into exam_marks (paper_id, student_id, school_id, marks, absent) values (${paper!.id}, ${kids[i]!.id}, ${t!.schoolId}, ${marks[i]!}, false)`;
  });
  afterAll(async () => {
    await owner.sql`update sections set class_teacher_id = ${originalTeacher} where id = ${sectionId}`;
    await owner.sql`delete from exams where name = 'Unit test 1'`;
    await owner.close(); await closeApp();
  });

  it('only lets a teacher work on a section they teach', async () => {
    expect((await call(teacher, 'GET', `/api/academic/remedial/suggest?sectionId=${sectionId}&subject=Maths`)).status).toBe(404);
    expect((await call(parent, 'GET', '/api/academic/doubts')).status).toBe(403);
    await owner.sql`update sections set class_teacher_id = ${teacherId} where id = ${sectionId}`;
    expect((await call(teacher, 'GET', `/api/academic/remedial/suggest?sectionId=${sectionId}&subject=Maths`)).status).toBe(200);
  });

  it('suggests the students under the line and makes a support group of them', async () => {
    const s = (await call(teacher, 'GET', `/api/academic/remedial/suggest?sectionId=${sectionId}&subject=maths&threshold=40`)).body;
    expect(s.exam).toBe('Unit test 1');
    expect(s.items.map((i: any) => i.percent)).toEqual([20, 35]);
    const made = await call(teacher, 'POST', '/api/academic/remedial', { name: 'Maths support', subject: 'Maths', sectionId, meets: 'Tue 3:30', studentIds: s.items.map((i: any) => i.studentId) });
    expect(made.status).toBe(201);
    expect(made.body.members).toBe(2);
    const detail = (await call(teacher, 'GET', `/api/academic/remedial/${made.body.id}`)).body;
    expect(detail.members.length).toBe(2);
    expect((await call(teacher, 'DELETE', `/api/academic/remedial/${made.body.id}/members/${s.items[0].studentId}`)).status).toBe(200);
    expect((await call(teacher, 'DELETE', `/api/academic/remedial/${made.body.id}/members/${s.items[0].studentId}`)).status).toBe(404);
    // A student from another section cannot be added.
    const [far] = await owner.sql`select id from students where section_id <> ${sectionId} and school_id = (select school_id from students where id = ${child.id}) limit 1`;
    if (far) expect((await call(teacher, 'POST', '/api/academic/remedial', { name: 'Maths support 2', subject: 'Maths', sectionId, studentIds: [far.id] })).status).toBe(400);
    expect((await call(other, 'GET', `/api/academic/remedial/${made.body.id}`)).status).toBe(404);
  });

  it('keeps an observation private until it is shared, and never about oneself', async () => {
    const ratings = { planning: 3, delivery: 3, engagement: 4, assessment: 2, management: 3 };
    expect((await call(teacher, 'POST', '/api/academic/observations', { teacherId, observedOn: '2026-12-01', ratings })).status).toBe(403);
    const adminId = (await owner.sql`select id from users where email = 'admin@kvp.school'`)[0]!.id;
    expect((await call(admin, 'POST', '/api/academic/observations', { teacherId: adminId, observedOn: '2026-12-01', ratings })).status).toBe(400);
    const o = await call(admin, 'POST', '/api/academic/observations', { teacherId, sectionId, subject: 'Maths', observedOn: '2026-12-01', ratings, strengths: 'Clear board work', nextSteps: 'More questions to the back row' });
    expect(o.status).toBe(201);
    expect(Number(o.body.overall)).toBe(3);
    expect((await call(teacher, 'GET', '/api/academic/observations/me')).body).toEqual([]);
    expect((await call(admin, 'POST', `/api/academic/observations/${o.body.id}/share`)).status).toBe(200);
    expect((await call(admin, 'POST', `/api/academic/observations/${o.body.id}/share`)).status).toBe(409);
    expect((await call(teacher, 'GET', '/api/academic/observations/me')).body[0]).toMatchObject({ subject: 'Maths', nextSteps: 'More questions to the back row' });
    expect((await call(teacher, 'GET', '/api/academic/observations')).status).toBe(403);
  });

  it('shows attendance and failed papers per student, and records the decision with a reason for a hold', async () => {
    expect((await call(teacher, 'GET', `/api/academic/promotion?sectionId=${sectionId}`)).status).toBe(403);
    const r = (await call(admin, 'GET', `/api/academic/promotion?sectionId=${sectionId}`)).body;
    const weak = r.items.find((i: any) => i.studentId === kids[0]!.id);
    expect(weak).toMatchObject({ failedPapers: 1, suggestion: 'review' });
    const strong = r.items.find((i: any) => i.studentId === kids[2]!.id);
    expect(strong).toMatchObject({ failedPapers: 0 });
    expect((await call(admin, 'PUT', `/api/academic/promotion/${kids[0]!.id}`, { decision: 'hold' })).status).toBe(400);
    expect((await call(admin, 'PUT', `/api/academic/promotion/${kids[0]!.id}`, { decision: 'hold', remark: 'Attendance and two weak papers' })).status).toBe(200);
    expect((await call(admin, 'PUT', `/api/academic/promotion/${kids[2]!.id}`, { decision: 'promote' })).status).toBe(200);
    const again = (await call(admin, 'GET', `/api/academic/promotion?sectionId=${sectionId}`)).body;
    expect(again.decided).toBe(2);
    expect(again.items.find((i: any) => i.studentId === kids[0]!.id)).toMatchObject({ decision: 'hold', remark: 'Attendance and two weak papers' });
  });

  it('carries a parent\'s question to the teacher and the answer back', async () => {
    const asked = await call(parent, 'POST', `/api/parent/children/${child.id}/doubts`, { subject: 'Maths', question: 'How do I add fractions with different denominators?' });
    expect(asked.status).toBe(201);
    expect((await call(parent, 'POST', '/api/parent/children/00000000-0000-4000-8000-000000000000/doubts', { subject: 'Maths', question: 'Not my child at all' })).status).toBe(404);
    const open = (await call(teacher, 'GET', '/api/academic/doubts')).body;
    expect(open.length).toBe(1);
    expect(open[0]).toMatchObject({ subject: 'Maths', status: 'open' });
    expect((await call(other, 'GET', '/api/academic/doubts')).body).toEqual([]);
    expect((await call(teacher, 'POST', `/api/academic/doubts/${asked.body.id}/answer`, { answer: 'Make the denominators the same first.' })).status).toBe(200);
    expect((await call(teacher, 'POST', `/api/academic/doubts/${asked.body.id}/answer`, { answer: 'Again' })).status).toBe(409);
    expect((await call(teacher, 'GET', '/api/academic/doubts')).body).toEqual([]);
    expect((await call(parent, 'GET', `/api/parent/children/${child.id}/doubts`)).body[0]).toMatchObject({ status: 'answered', answer: 'Make the denominators the same first.' });
  });
});

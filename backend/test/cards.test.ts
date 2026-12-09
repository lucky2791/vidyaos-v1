import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, ownerDb, parentLogin } from './helpers.js';

const owner = ownerDb();
// A real 1×1 PNG.
const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

async function pdf(token: string, url: string, body?: object) {
  const r = await (await getApp()).inject({ method: body ? 'POST' : 'GET', url, payload: body, headers: { authorization: `Bearer ${token}` } });
  return { status: r.statusCode, head: r.rawPayload.subarray(0, 4).toString(), size: r.rawPayload.length };
}

describe('a school\'s own identity and admit cards', () => {
  let admin: string, teacher: string, other: string, parent: string;
  let pupil: { id: string; sectionId: string }, exam: { examId: string; classId: string; subject: string; sectionId: string };

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    [exam] = await owner.sql`
      select p.exam_id, p.class_id, p.subject, s.id as section_id from exam_papers p
      join sections s on s.class_id = p.class_id join schools sc on sc.id = p.school_id
      where sc.code like 'KVP%' and exists (select 1 from students st where st.section_id = s.id and st.status = 'active') limit 1` as any;
    [pupil] = await owner.sql`select id, section_id from students where section_id = ${exam.sectionId} and status = 'active' limit 1` as any;
  });
  afterAll(async () => {
    await owner.sql`delete from card_designs`;
    await owner.sql`delete from person_photos`;
    await owner.close();
    await closeApp();
  });

  it('starts with a standard design that only the school admin changes', async () => {
    const start = await call(admin, 'GET', '/api/cards/designs');
    expect(start.body.student).toMatchObject({ template: 'classic', photo: true });
    expect(start.body.admit).toMatchObject({ perPage: 2, title: 'ADMIT CARD' });
    expect((await call(teacher, 'PUT', '/api/cards/designs/student', start.body.student)).status).toBe(403);
    expect((await call(parent, 'GET', '/api/cards/designs')).status).toBe(403);
  });

  it('saves a design for its own school and refuses one that cannot print', async () => {
    const design = { template: 'portrait', color: '#0F766E', fields: ['class', 'blood'], photo: true, logo: true, qr: true, signLabel: 'Head', layout: null };
    expect((await call(admin, 'PUT', '/api/cards/designs/student', design)).status).toBe(200);
    expect((await call(admin, 'GET', '/api/cards/designs')).body.student).toEqual(design);
    expect((await call(other, 'GET', '/api/cards/designs')).body.student.template).toBe('classic');
    expect((await call(admin, 'PUT', '/api/cards/designs/student', { ...design, template: 'free' })).status).toBe(400);
    expect((await call(admin, 'PUT', '/api/cards/designs/student', { ...design, fields: ['password'] })).status).toBe(400);
  });

  it('keeps the places a school dragged its card parts to, and refuses places off the card', async () => {
    const { student, admit } = (await call(admin, 'GET', '/api/cards/designs')).body;
    const layout = { photo: { x: 0.6, y: 0.25 }, name: { x: 0.04, y: 0.25 } };
    expect((await call(admin, 'PUT', '/api/cards/designs/student', { ...student, template: 'classic', layout })).status).toBe(200);
    expect((await call(admin, 'GET', '/api/cards/designs')).body.student.layout).toEqual(layout);
    expect(await pdf(admin, '/api/cards/preview/student', { ...student, layout })).toMatchObject({ status: 200, head: '%PDF' });
    expect(await pdf(admin, '/api/cards/preview/admit', { ...admit, layout: { photo: { x: 0.1, y: 0.2 } } })).toMatchObject({ status: 200, head: '%PDF' });
    expect((await call(admin, 'PUT', '/api/cards/designs/student', { ...student, layout: { photo: { x: 1.5, y: 0 } } })).status).toBe(400);
    expect((await call(admin, 'PUT', '/api/cards/designs/student', { ...student, layout: { password: { x: 0, y: 0 } } })).status).toBe(400);
    expect((await call(admin, 'PUT', '/api/cards/designs/student', { ...student, layout: null })).status).toBe(200);
  });

  it('previews every layout before it is saved', async () => {
    const { student, staff, admit } = (await call(admin, 'GET', '/api/cards/designs')).body;
    for (const template of ['classic', 'stripe', 'portrait', 'plain']) {
      expect(await pdf(admin, '/api/cards/preview/student', { ...student, template })).toMatchObject({ status: 200, head: '%PDF' });
    }
    expect(await pdf(admin, '/api/cards/preview/staff', staff)).toMatchObject({ status: 200, head: '%PDF' });
    expect(await pdf(admin, '/api/cards/preview/admit', { ...admit, perPage: 1, instructions: ['Bring this card.', 'पेन साथ लाएँ'] })).toMatchObject({ status: 200, head: '%PDF' });
  });

  it('keeps photos inside the school and prints them', async () => {
    const url = `/api/cards/photo/student/${pupil.id}`;
    const people = () => call(admin, 'GET', `/api/cards/people/student?sectionId=${pupil.sectionId}`);
    const without = await pdf(admin, `/api/students/id-cards.pdf?sectionId=${pupil.sectionId}`);
    expect(without).toMatchObject({ status: 200, head: '%PDF' });

    expect((await call(other, 'PUT', url, { dataUrl: PHOTO })).status).toBe(404);
    expect((await call(teacher, 'PUT', url, { dataUrl: PHOTO })).status).toBe(403);
    expect((await call(admin, 'PUT', url, { dataUrl: 'data:image/png;base64,aGVsbG8=' })).status).toBe(400);
    expect((await call(admin, 'PUT', url, { dataUrl: PHOTO })).status).toBe(200);
    expect((await call(admin, 'PUT', url, { dataUrl: PHOTO })).status).toBe(200);
    expect((await owner.sql`select count(*)::int as n from person_photos where student_id = ${pupil.id}`)[0]!.n).toBe(1);

    expect((await call(admin, 'GET', url)).body.photo).toBe(PHOTO);
    expect((await call(other, 'GET', url)).body.photo).toBeNull();
    expect((await people()).body.find((p: any) => p.id === pupil.id).hasPhoto).toBe(true);
    const withOne = await pdf(admin, `/api/students/id-cards.pdf?sectionId=${pupil.sectionId}`);
    expect(withOne).toMatchObject({ status: 200, head: '%PDF' });

    expect((await call(admin, 'DELETE', url)).status).toBe(200);
    expect((await people()).body.find((p: any) => p.id === pupil.id).hasPhoto).toBe(false);
  });

  it('prints staff cards', async () => {
    const staff = (await call(admin, 'GET', '/api/cards/people/staff')).body;
    expect(staff.length).toBeGreaterThan(1);
    expect((await call(admin, 'PUT', `/api/cards/photo/staff/${staff[0].id}`, { dataUrl: PHOTO })).status).toBe(200);
    expect(await pdf(admin, '/api/cards/staff.pdf')).toMatchObject({ status: 200, head: '%PDF' });
    expect((await pdf(teacher, '/api/cards/staff.pdf')).status).toBe(403);
  });

  it('puts the date sheet on admit cards', async () => {
    const url = `/api/exams/${exam.examId}/datesheet`;
    const entry = { subject: exam.subject, date: '2027-03-02', startTime: '09:00', endTime: '12:00' };
    const save = (token: string, e: object) => call(token, 'PUT', url, { classId: exam.classId, entries: [e] });
    expect((await save(teacher, entry)).status).toBe(403);
    expect((await save(other, entry)).status).toBe(404);
    expect((await save(admin, { ...entry, date: '2027-02-31' })).status).toBe(400);
    expect((await save(admin, { ...entry, endTime: '08:00' })).status).toBe(400);
    expect((await save(admin, entry)).status).toBe(200);
    const sheet = (await call(admin, 'GET', url)).body;
    expect(sheet.find((p: any) => p.classId === exam.classId && p.subject === exam.subject)).toMatchObject(entry);
    expect(await pdf(admin, `/api/exams/${exam.examId}/admit-cards.pdf?sectionId=${exam.sectionId}`)).toMatchObject({ status: 200, head: '%PDF' });
  });
});

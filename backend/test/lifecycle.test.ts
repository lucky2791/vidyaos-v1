import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, ownerDb } from './helpers.js';

const owner = ownerDb();
let admin: string;
let teacher: string;
let from: { id: string; classId: string };
let to: { id: string; classId: string };
let kvp: string;
let pupils: { id: string; rollNo: number | null; classId: string; sectionId: string; status: string }[];

const state = () => owner.sql<typeof pupils>`select id, roll_no, class_id, section_id, status from students where id in ${owner.sql(pupils.map((p) => p.id))} order by id`;
const pdf = async (url: string) => (await (await getApp()).inject({ method: 'GET', url, headers: { authorization: `Bearer ${admin}` } })).rawPayload.subarray(0, 4).toString();

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  teacher = await login('teacher@kvp.school');
  kvp = (await owner.sql<{ id: string }[]>`select id from schools where name like 'Kashi%'`)[0]!.id;
  const sections = await owner.sql<{ id: string; classId: string }[]>`
    select se.id, se.class_id from sections se join classes c on c.id = se.class_id where se.school_id = ${kvp}
      and exists (select 1 from students st where st.section_id = se.id and st.status = 'active') order by c.grade desc, se.name limit 2`;
  [to, from] = [sections[0]!, sections[1]!];
  pupils = await owner.sql`select id, roll_no, class_id, section_id, status from students where section_id = ${from.id} and status = 'active' order by id`;
});
afterAll(async () => {
  await owner.sql`delete from student_history`;
  await owner.sql`delete from certificates`;
  for (const p of pupils) await owner.sql`update students set class_id = ${p.classId}, section_id = ${p.sectionId}, roll_no = ${p.rollNo}, status = ${p.status}, category = null where id = ${p.id}`;
  await owner.sql`delete from counters where key like 'certificate:%'`;
  await owner.close();
  await closeApp();
});

describe('year-end promotion', () => {
  it('moves a section up, keeps some back, records the old class and cannot be run twice', async () => {
    const body = { fromSectionId: from.id, toSectionId: to.id, keepBackIds: [pupils[0]!.id] };
    expect((await call(teacher, 'POST', '/api/students/promote', body)).status).toBe(403);
    const r = await call(admin, 'POST', '/api/students/promote', body);
    expect(r.body).toMatchObject({ moved: pupils.length - 1, heldBack: 1 });
    const now = await state();
    expect(now.find((s) => s.id === pupils[0]!.id)!.sectionId).toBe(from.id);
    expect(now.filter((s) => s.sectionId === to.id && s.classId === to.classId && s.rollNo === null)).toHaveLength(pupils.length - 1);
    expect((await owner.sql`select 1 from student_history where section_id = ${from.id}`)).toHaveLength(pupils.length);
    expect((await call(admin, 'POST', '/api/students/promote', body)).status).toBe(409);

    // Those who have just arrived are not moved again with the class they joined.
    const next = await call(admin, 'POST', '/api/students/promote', { fromSectionId: to.id, toSectionId: null });
    expect((await state()).filter((s) => s.status === 'active' && s.sectionId === to.id)).toHaveLength(pupils.length - 1);

    const list = (await call(admin, 'GET', '/api/students/promotions')).body;
    expect(list.map((p: any) => p.batchId)).toEqual([next.body.batchId, r.body.batchId]);
    expect((await call(admin, 'POST', `/api/students/promotions/${next.body.batchId}/undo`)).status).toBe(200);
    expect((await call(admin, 'POST', `/api/students/promotions/${r.body.batchId}/undo`)).status).toBe(200);
    expect(await state()).toEqual(pupils);
  });
});

describe('certificates and cards', () => {
  it('issues a transfer certificate only once, and not over unpaid fees by accident', async () => {
    const [owing] = await owner.sql<{ id: string }[]>`select i.student_id as id from invoices i where i.school_id = ${kvp} and i.status in ('due','overdue')
      and i.student_id in ${owner.sql(pupils.map((p) => p.id))} limit 1`;
    const sid = owing?.id ?? pupils[0]!.id;
    const issue = (body: object) => call(admin, 'POST', `/api/students/${sid}/certificates`, body);
    expect((await call(teacher, 'POST', `/api/students/${sid}/certificates`, { kind: 'bonafide' })).status).toBe(403);
    const bonafide = await issue({ kind: 'bonafide', purpose: 'a bank account' });
    expect(bonafide.body.number).toMatch(/^BON-\d{4}-0001$/);
    expect(await pdf(`/api/certificates/${bonafide.body.id}.pdf`)).toBe('%PDF');
    if (owing) expect((await issue({ kind: 'transfer' })).status).toBe(409);
    const tc = await issue({ kind: 'transfer', reason: 'Family moved', allowDues: true });
    expect(tc.status).toBe(201);
    expect((await owner.sql`select status from students where id = ${sid}`)[0]!.status).toBe('inactive');
    expect((await issue({ kind: 'transfer', allowDues: true })).status).toBe(409);
    expect(await pdf(`/api/certificates/${tc.body.id}.pdf`)).toBe('%PDF');
    expect((await call(admin, 'GET', `/api/students/${sid}/certificates`)).body).toHaveLength(2);
  });

  it('keeps the new details unless they are sent', async () => {
    const st = (await call(admin, 'GET', `/api/students/${pupils[1]!.id}`)).body;
    const base = { admissionNo: st.admissionNo, firstName: st.firstName, lastName: st.lastName, gender: st.gender, dob: st.dob, sectionId: st.sectionId, rollNo: st.rollNo, bloodGroup: st.bloodGroup, address: st.address, status: st.status };
    expect((await call(admin, 'PUT', `/api/students/${st.id}`, { ...base, category: 'OBC' })).body.category).toBe('OBC');
    expect((await call(admin, 'PUT', `/api/students/${st.id}`, base)).body.category).toBe('OBC');
    expect((await call(admin, 'PUT', `/api/students/${st.id}`, { ...base, category: null })).body.category).toBeNull();
  });

  it('prints identity cards and admit cards', async () => {
    expect(await pdf(`/api/students/id-cards.pdf?sectionId=${from.id}`)).toBe('%PDF');
    const [paper] = await owner.sql<{ examId: string; sectionId: string }[]>`
      select p.exam_id, se.id as section_id from exam_papers p join sections se on se.class_id = p.class_id
      where p.school_id = ${kvp} and exists (select 1 from students st where st.section_id = se.id and st.status = 'active') limit 1`;
    expect(await pdf(`/api/exams/${paper!.examId}/admit-cards.pdf?sectionId=${paper!.sectionId}`)).toBe('%PDF');
  });
});

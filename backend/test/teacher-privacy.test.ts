import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, ownerDb } from './helpers.js';

const owner = ownerDb();
let admin: string;
let teacher: string;
/** A section the teacher has, one they only teach in, and one they have nothing to do with. */
let own: string;
let taught: string;
let other: string;
let periodAdded: string | null = null;
let me: string;

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  teacher = await login('teacher@kvp.school');
  const [u] = await owner.sql<{ id: string; schoolId: string }[]>`select id, school_id from users where email = 'teacher@kvp.school'`;
  me = u!.id;
  const mine = await owner.sql<{ id: string }[]>`
    select se.id from sections se where se.school_id = ${u!.schoolId} and (se.class_teacher_id = ${me}
      or exists (select 1 from timetable_entries t where t.section_id = se.id and t.teacher_id = ${me}))`;
  own = (await owner.sql<{ id: string }[]>`select id from sections where class_teacher_id = ${me} limit 1`)[0]!.id;
  const free = await owner.sql<{ id: string }[]>`
    select se.id from sections se where se.school_id = ${u!.schoolId} and se.id not in ${owner.sql(mine.map((m) => m.id))}
      and exists (select 1 from students st where st.section_id = se.id and st.status = 'active') order by se.id`;
  other = free[0]!.id;
  // Give the teacher one period in a second section, so there is one they teach but do not head.
  taught = free[1]!.id;
  // A slot in which both the teacher and that section are free.
  const [slot] = await owner.sql<{ periodId: string; day: number }[]>`
    select p.id as period_id, d as day from timetable_periods p cross join generate_series(1, 6) d
    where p.school_id = ${u!.schoolId} and not exists (select 1 from timetable_entries t
      where t.period_id = p.id and t.day = d and (t.teacher_id = ${me} or t.section_id = ${taught})) limit 1`;
  const [row] = await owner.sql<{ id: string }[]>`
    insert into timetable_entries (school_id, section_id, period_id, day, subject, teacher_id)
    values (${u!.schoolId}, ${taught}, ${slot!.periodId}, ${slot!.day}, 'Games', ${me}) returning id`;
  periodAdded = row!.id;
});
afterAll(async () => {
  if (periodAdded) await owner.sql`delete from timetable_entries where id = ${periodAdded}`;
  await owner.close();
  await closeApp();
});

const pupil = async (sectionId: string) => (await owner.sql<{ id: string; phone: string }[]>`
  select st.id, u.phone from students st join guardians g on g.student_id = st.id join users u on u.id = g.user_id
  where st.section_id = ${sectionId} and st.status = 'active' limit 1`)[0]!;

describe('what a teacher sees of students', () => {
  it('lists only the sections they head or teach, and never fees', async () => {
    const r = await call(teacher, 'GET', '/api/students?pageSize=200');
    const sections = new Set(r.body.items.map((i: any) => i.sectionId));
    expect(sections.has(own)).toBe(true);
    expect(sections.has(taught)).toBe(true);
    expect(sections.has(other)).toBe(false);
    expect(r.raw).not.toMatch(/duePaise|overduePaise|classTeacherId/);
    const all = (await call(admin, 'GET', '/api/students?pageSize=1')).body.total;
    expect(r.body.total).toBeLessThan(all);
    expect((await call(admin, 'GET', '/api/students?pageSize=1')).body.items[0].duePaise).toBeDefined();
  });

  it('gives parents\' contacts to the class teacher only', async () => {
    const mine = await call(teacher, 'GET', `/api/students/${(await pupil(own)).id}`);
    expect(mine.body.guardians[0].phone).toBeTruthy();
    expect(mine.body.invoices).toBeUndefined();
    expect(mine.body.duePaise).toBeUndefined();

    const child = await pupil(taught);
    const subject = await call(teacher, 'GET', `/api/students/${child.id}`);
    expect(subject.status).toBe(200);
    expect(subject.body.guardianPhone).toBeNull();
    expect(subject.body.address).toBeNull();
    expect(subject.body.guardians.every((g: any) => g.phone === null && g.email === null)).toBe(true);
    expect(subject.raw).not.toContain(child.phone);
    // Nor can the number be found by searching for it.
    expect((await call(teacher, 'GET', `/api/students?q=${encodeURIComponent(child.phone)}`)).body.total).toBe(0);
    expect((await call(admin, 'GET', `/api/students?q=${encodeURIComponent(child.phone)}`)).body.total).toBeGreaterThan(0);
  });

  it('hides every other section, whichever way it is asked', async () => {
    const child = await pupil(other);
    const month = new Date().toISOString().slice(0, 7);
    expect((await call(teacher, 'GET', `/api/students/${child.id}`)).status).toBe(404);
    expect((await call(teacher, 'GET', `/api/attendance/students/${child.id}?month=${month}`)).status).toBe(404);
    expect((await call(teacher, 'GET', `/api/attendance/roster?sectionId=${other}`)).status).toBe(404);
    expect((await call(teacher, 'GET', `/api/attendance/roster?sectionId=${taught}`)).status).toBe(200);
    expect((await call(teacher, 'GET', `/api/students?sectionId=${other}`)).body.total).toBe(0);
    const report = (await call(teacher, 'GET', '/api/reports/attendance')).body;
    expect(report.items.map((i: any) => i.id)).not.toContain(child.id);
    expect((await call(admin, 'GET', `/api/students/${child.id}`)).status).toBe(200);
  });
});

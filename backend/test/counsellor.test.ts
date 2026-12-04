import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, ownerDb, parentLogin, worker } from './helpers.js';
import { open, seal } from '../src/modules/counsellor/counsellor.routes.js';
import { config } from './helpers.js';

const owner = ownerDb();
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const PASSWORD = 'Counsel@2026';

describe('sealed text', () => {
  it('opens only with the same school\'s key', () => {
    const s = seal(config, 'school-a', 'Anxious before exams');
    expect(s).not.toContain('Anxious');
    expect(open(config, 'school-a', s)).toBe('Anxious before exams');
    expect(open(config, 'school-b', s)).toBeNull();
    expect(open(config, 'school-a', 'garbage')).toBeNull();
  });
});

describe('counsellor desk', () => {
  let admin: string, teacher: string, other: string, parent: string, counsellor: string, child: any, schoolId: string;

  beforeAll(async () => {
    admin = await login('admin@kvp.school'); teacher = await login('teacher@kvp.school'); other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    for (const t of ['counsellor_appointments', 'counsellor_requests', 'counsellor_notes', 'counsellor_cases']) await owner.sql`delete from ${owner.sql(t)}`;
    await owner.sql`delete from users where email = 'counsellor@kvp.school'`;
    const [r] = await owner.sql`select id, school_id from roles where key = 'counsellor' and school_id = (select school_id from users where email = 'admin@kvp.school')`;
    schoolId = r!.schoolId;
    const made = await call(admin, 'POST', '/api/users', { name: 'Meera Rao', email: 'counsellor@kvp.school', roleId: r!.id, password: PASSWORD });
    expect(made.status).toBe(201);
    counsellor = await login('counsellor@kvp.school', PASSWORD);
  });
  afterAll(async () => { await owner.close(); await closeApp(); });

  it('keeps the whole desk away from admins, teachers and parents', async () => {
    for (const t of [admin, teacher, parent]) expect((await call(t, 'GET', '/api/counsellor/cases')).status).toBe(403);
    expect((await call(admin, 'GET', '/api/counsellor/signals')).status).toBe(403);
    expect((await call(admin, 'POST', '/api/counsellor/cases', { studentId: child.id })).status).toBe(403);
    expect((await call(other, 'GET', '/api/counsellor/cases')).status).toBe(403);
  });

  it('opens a case under a code, stores notes sealed, and logs every reading', async () => {
    const c = await call(counsellor, 'POST', '/api/counsellor/cases', { studentId: child.id });
    expect(c.status).toBe(201);
    expect(c.body.code).toMatch(/^C-\d{4}-0001$/);
    expect((await call(counsellor, 'POST', '/api/counsellor/cases', { studentId: child.id })).status).toBe(409);
    const n = await call(counsellor, 'POST', `/api/counsellor/cases/${c.body.id}/notes`, { sessionOn: today, body: 'Worried about the board exams; sleeping badly.', followUpOn: today });
    expect(n.status).toBe(201);

    const [raw] = await owner.sql`select body_enc from counsellor_notes where id = ${n.body.id}`;
    expect(raw!.bodyEnc).not.toContain('board exams');

    const list = (await call(counsellor, 'GET', '/api/counsellor/cases')).body;
    expect(list[0]).toMatchObject({ code: c.body.code });
    expect(JSON.stringify(list)).not.toContain(child.firstName);
    expect(JSON.stringify(list)).not.toContain('board exams');

    const [before] = await owner.sql`select count(*)::int n from audit_log where action = 'counsellor.case_viewed'`;
    const one = (await call(counsellor, 'GET', `/api/counsellor/cases/${c.body.id}`)).body;
    expect(one.firstName).toBe(child.firstName);
    expect(one.notes[0].body).toBe('Worried about the board exams; sleeping badly.');
    const [after] = await owner.sql`select count(*)::int n from audit_log where action = 'counsellor.case_viewed'`;
    expect(after!.n).toBe(before!.n + 1);

    expect((await call(counsellor, 'POST', `/api/counsellor/cases/${c.body.id}/close`)).status).toBe(200);
    expect((await call(counsellor, 'POST', `/api/counsellor/cases/${c.body.id}/notes`, { sessionOn: today, body: 'One more thing after closing' })).status).toBe(409);
    expect((await call(counsellor, 'POST', `/api/counsellor/cases/${c.body.id}/close`)).status).toBe(404);
    const again = await call(counsellor, 'POST', '/api/counsellor/cases', { studentId: child.id });
    expect(again.body.code).toMatch(/-0002$/);
  });

  it('turns totals into a short list of reasons to check in', async () => {
    const [st] = await owner.sql`select id, section_id, school_id from students where school_id = ${schoolId} and id <> ${child.id} and status = 'active' order by id limit 1`;
    await owner.sql`delete from attendance where student_id = ${st!.id}`;
    for (let i = 1; i <= 12; i++) {
      const d = new Date(Date.now() - i * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      await owner.sql`insert into attendance (school_id, student_id, section_id, date, status) values (${schoolId}, ${st!.id}, ${st!.sectionId}, ${d}, ${i <= 6 ? 'A' : 'P'})`;
    }
    const s = (await call(counsellor, 'GET', '/api/counsellor/signals')).body;
    const mine = s.items.find((x: any) => x.studentId === st!.id);
    expect(mine.why[0]).toMatch(/Attendance 50% in the last 30 days/);
    expect(s.items.find((x: any) => x.studentId === child.id)).toBeUndefined(); // already has an open case
  });

  it('lets a parent ask in private, tells only counsellors, and shows the parent no notes', async () => {
    await owner.sql`delete from counsellor_cases`;
    const asked = await call(parent, 'POST', `/api/parent/children/${child.id}/counsellor`, { note: 'He has stopped talking about school.' });
    expect(asked.status).toBe(201);
    expect((await call(parent, 'POST', `/api/parent/children/${child.id}/counsellor`, { note: 'again' })).status).toBe(400);
    expect((await call(parent, 'POST', '/api/parent/children/00000000-0000-4000-8000-000000000000/counsellor', {})).status).toBe(404);
    const [raw] = await owner.sql`select note_enc from counsellor_requests where id = ${asked.body.id}`;
    expect(raw!.noteEnc).not.toContain('stopped talking');
    const w = worker(await getApp()); while ((await w.tick()) > 0);
    const [told] = await owner.sql`select count(*)::int n from notifications where title = 'A new counselling request'`;
    expect(told!.n).toBe(1);

    const reqs = (await call(counsellor, 'GET', '/api/counsellor/requests')).body;
    expect(reqs[0]).toMatchObject({ firstName: child.firstName, note: 'He has stopped talking about school.' });
    expect((await call(teacher, 'GET', '/api/counsellor/requests')).status).toBe(403);

    expect((await call(counsellor, 'POST', `/api/counsellor/requests/${asked.body.id}/schedule`, { onDate: today, atTime: '11:30' })).status).toBe(200);
    expect((await call(counsellor, 'POST', `/api/counsellor/requests/${asked.body.id}/schedule`, { onDate: today, atTime: '11:30' })).status).toBe(409);
    const mine = (await call(parent, 'GET', `/api/parent/children/${child.id}/counsellor`)).body;
    expect(mine.requests[0].status).toBe('scheduled');
    expect(mine.appointments[0]).toMatchObject({ atTime: '11:30' });
    expect(JSON.stringify(mine)).not.toContain('stopped talking');
    const appts = (await call(counsellor, 'GET', '/api/counsellor/appointments')).body;
    expect(appts.length).toBe(1);
    expect((await call(counsellor, 'POST', `/api/counsellor/appointments/${appts[0].id}/done`)).status).toBe(200);
    expect((await call(counsellor, 'GET', '/api/counsellor/appointments')).body).toEqual([]);
  });
});


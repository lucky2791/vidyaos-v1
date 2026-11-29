import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, parentLogin, worker } from './helpers.js';

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

describe('timetable and homework', () => {
  let admin: string, teacher: string, accountant: string, parent: string, other: string;
  let periods: any[], own: any, foreign: any, child: any;

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    accountant = await login('accounts@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    periods = (await call(admin, 'GET', '/api/timetable/periods')).body;
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    const sections = (await call(admin, 'GET', '/api/homework/sections')).body;
    const mine = (await call(teacher, 'GET', '/api/homework/sections')).body;
    own = mine[0];
    foreign = sections.find((s: any) => !mine.some((m: any) => m.id === s.id));
  });
  afterAll(closeApp);

  it('serves periods and a week for a section', async () => {
    expect(periods.length).toBe(7);
    expect(periods[0]).toMatchObject({ startsAt: '08:00', endsAt: '08:45', isBreak: false });
    const t = await call(teacher, 'GET', `/api/timetable/sections/${own.id}`);
    expect(t.body.entries.length).toBe(36);
    const mine = await call(teacher, 'GET', '/api/timetable/mine');
    expect(mine.body.entries.length).toBeGreaterThan(0);
  });

  it('lets only timetable managers edit, and blocks teacher clashes', async () => {
    const week = (await call(admin, 'GET', `/api/timetable/sections/${own.id}`)).body;
    const first = week.entries.find((e: any) => e.day === 1 && e.periodId === periods[0].id);
    const body = { day: 1, periodId: periods[0].id, subject: 'Moral Science', teacherId: first.teacherId };
    expect((await call(teacher, 'PUT', `/api/timetable/sections/${own.id}/slots`, body)).status).toBe(403);
    expect((await call(admin, 'PUT', `/api/timetable/sections/${own.id}/slots`, body)).status).toBe(200);
    const clash = await call(admin, 'PUT', `/api/timetable/sections/${foreign.id}/slots`, body);
    expect(clash.status).toBe(409);
    expect(clash.body.error.message).toMatch(/already has another class/);
    const brk = periods.find((p) => p.isBreak);
    expect((await call(admin, 'PUT', `/api/timetable/sections/${own.id}/slots`, { ...body, periodId: brk.id })).status).toBe(400);
  });

  it('keeps schools apart', async () => {
    const body = { day: 2, periodId: periods[0].id, subject: 'X', teacherId: null };
    expect((await call(other, 'PUT', `/api/timetable/sections/${own.id}/slots`, body)).status).toBe(404);
    expect((await call(other, 'GET', `/api/timetable/sections/${own.id}`)).body.entries).toEqual([]);
    expect((await call(other, 'GET', `/api/homework?sectionId=${own.id}`)).body.items).toEqual([]);
  });

  it('rejects overlapping periods', async () => {
    const r = await call(admin, 'PUT', '/api/timetable/periods', {
      periods: [{ label: 'A', startsAt: '08:00', endsAt: '09:00' }, { label: 'B', startsAt: '08:30', endsAt: '09:30' }],
    });
    expect(r.status).toBe(400);
  });

  it('limits homework to own sections, valid dates and permitted roles', async () => {
    const body = { sectionId: own.id, subject: 'Hindi', title: 'Learn the poem', dueDate: inDays(2) };
    expect((await call(accountant, 'POST', '/api/homework', body)).status).toBe(403);
    expect((await call(teacher, 'POST', '/api/homework', { ...body, sectionId: foreign.id })).status).toBe(403);
    expect((await call(teacher, 'POST', '/api/homework', { ...body, dueDate: inDays(-3) })).status).toBe(400);
    expect((await call(parent, 'POST', '/api/homework', body)).status).toBe(403);
    expect((await call(parent, 'GET', '/api/homework')).status).toBe(403);
  });

  it('shows new homework to the parent and notifies them', async () => {
    const section = (await call(admin, 'GET', '/api/classes')).body
      .flatMap((c: any) => c.sections.map((s: any) => ({ ...s, label: `${c.name}-${s.name}` })))
      .find((s: any) => s.label === `${child.className}-${child.sectionName}`);
    const made = await call(admin, 'POST', '/api/homework', { sectionId: section.id, subject: 'EVS', title: 'Bring a leaf', dueDate: inDays(1) });
    expect(made.status).toBe(201);
    const w = worker(await getApp());
    while ((await w.tick()) > 0);
    const list = await call(parent, 'GET', `/api/parent/children/${child.id}/homework`);
    expect(list.body[0]).toMatchObject({ title: 'Bring a leaf', subject: 'EVS' });
    const notes = await call(parent, 'GET', '/api/notifications');
    expect(JSON.stringify(notes.body)).toContain('EVS homework');
    expect((await call(parent, 'GET', `/api/parent/children/${child.id}/timetable`)).body.periods.length).toBe(7);
    expect((await call(teacher, 'DELETE', `/api/homework/${made.body.id}`)).status).toBe(403);
    expect((await call(admin, 'DELETE', `/api/homework/${made.body.id}`)).status).toBe(200);
  });
});

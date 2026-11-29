import { afterAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, worker } from './helpers.js';
import { addDays, todayIn } from '../src/core/util.js';
import { attendancePercent, editRule } from '../src/modules/attendance/attendance.domain.js';

afterAll(closeApp);
const today = todayIn('Asia/Kolkata');

describe('attendance rules (unit)', () => {
  it('edit window: teachers today + N days, mark_any any past day, nobody the future', () => {
    expect(editRule(today, today, 2, false).ok).toBe(true);
    expect(editRule(addDays(today, -2), today, 2, false).ok).toBe(true);
    expect(editRule(addDays(today, -3), today, 2, false).ok).toBe(false);
    expect(editRule(addDays(today, -30), today, 2, true).ok).toBe(true);
    expect(editRule(addDays(today, 1), today, 2, true).ok).toBe(false);
  });
  it('percentage: half day counts 0.5, late per setting', () => {
    expect(attendancePercent({ present: 8, late: 1, halfDay: 1, days: 10 }, true)).toBe(95);
    expect(attendancePercent({ present: 8, late: 1, halfDay: 1, days: 10 }, false)).toBe(90);
    expect(attendancePercent({ present: 0, late: 0, halfDay: 0, days: 0 }, true)).toBeNull();
  });
});

describe('attendance API', () => {
  it('teacher sees only own sections and marks a roster; absence notifies guardians', async () => {
    const t = await login('teacher@kvp.school');
    const list = await call(t, 'GET', `/api/attendance/sections?date=${today}`);
    expect(list.body.sections).toHaveLength(1);
    const sectionId = list.body.sections[0].id;
    const roster = await call(t, 'GET', `/api/attendance/roster?sectionId=${sectionId}&date=${today}`);
    expect(roster.body.canEdit).toBe(!roster.body.holiday);
    if (roster.body.holiday) return; // seed day is a holiday: nothing else to check
    const students = roster.body.students;
    const entries = students.map((s: any, i: number) => ({ studentId: s.id, status: i === 0 ? 'A' : 'P' }));
    // make sure the first one is newly absent
    await call(t, 'PUT', '/api/attendance', { sectionId, date: today, entries: entries.map((e: any) => ({ ...e, status: 'P' })) });
    const saved = await call(t, 'PUT', '/api/attendance', { sectionId, date: today, entries, opId: 'op-test-1' });
    expect(saved.status).toBe(200);
    expect(saved.body.newlyAbsent).toBe(1);
    const again = await call(t, 'PUT', '/api/attendance', { sectionId, date: today, entries, opId: 'op-test-1' });
    expect(again.body.duplicate).toBe(true);

    const app = await getApp();
    await worker(app).tick();
    const [n] = await app.deps.db.system((tx) => tx`
      select count(*)::int as n from notifications n join guardians g on g.user_id = n.user_id
      where g.student_id = ${students[0].id} and n.kind = 'attendance.absent'`);
    expect(n.n).toBeGreaterThan(0);
  });

  it('teacher cannot mark another section or an old date; principal can edit an old date', async () => {
    const t = await login('teacher@kvp.school');
    const admin = await login('admin@kvp.school');
    const all = (await call(admin, 'GET', `/api/attendance/sections?date=${today}`)).body.sections;
    const mine = (await call(t, 'GET', `/api/attendance/sections?date=${today}`)).body.sections[0];
    const other = all.find((s: any) => s.id !== mine.id);
    const roster = (await call(admin, 'GET', `/api/attendance/roster?sectionId=${other.id}&date=${today}`)).body;
    const entries = roster.students.slice(0, 2).map((s: any) => ({ studentId: s.id, status: 'P' }));
    expect((await call(t, 'PUT', '/api/attendance', { sectionId: other.id, date: today, entries })).status).toBe(403);

    // find a past school day older than the edit window
    let old = addDays(today, -6);
    for (let i = 0; i < 10; i++) { const d = addDays(today, -6 - i); if (new Date(d).getUTCDay() !== 0) { old = d; break; } }
    const mineRoster = (await call(t, 'GET', `/api/attendance/roster?sectionId=${mine.id}&date=${old}`)).body;
    if (mineRoster.holiday) return;
    const e2 = mineRoster.students.slice(0, 1).map((s: any) => ({ studentId: s.id, status: 'L' }));
    expect((await call(t, 'PUT', '/api/attendance', { sectionId: mine.id, date: old, entries: e2 })).status).toBe(403);
    const principal = await login('principal@kvp.school');
    expect((await call(principal, 'PUT', '/api/attendance', { sectionId: mine.id, date: old, entries: e2 })).status).toBe(200);
  });

  it('rejects holidays, future dates and students from other sections', async () => {
    const admin = await login('admin@kvp.school');
    const holidays = (await call(admin, 'GET', '/api/holidays')).body;
    const past = holidays.filter((h: any) => h.date <= today).pop();
    const all = (await call(admin, 'GET', `/api/attendance/sections`)).body.sections;
    const [a, b] = all;
    const ra = (await call(admin, 'GET', `/api/attendance/roster?sectionId=${a.id}`)).body.students;
    const rb = (await call(admin, 'GET', `/api/attendance/roster?sectionId=${b.id}`)).body.students;
    if (past) expect((await call(admin, 'PUT', '/api/attendance', { sectionId: a.id, date: past.date, entries: [{ studentId: ra[0].id, status: 'P' }] })).status).toBe(400);
    expect((await call(admin, 'PUT', '/api/attendance', { sectionId: a.id, date: addDays(today, 1), entries: [{ studentId: ra[0].id, status: 'P' }] })).status).toBe(403);
    const mixed = await call(admin, 'PUT', '/api/attendance', { sectionId: a.id, date: addDays(today, -1) === today ? today : today, entries: [{ studentId: rb[0].id, status: 'P' }] });
    expect([400]).toContain(mixed.status);
  });

  it('month calendar and trend are available', async () => {
    const admin = await login('admin@kvp.school');
    const s = (await call(admin, 'GET', '/api/students?pageSize=1')).body.items[0];
    const cal = await call(admin, 'GET', `/api/attendance/students/${s.id}?month=${today.slice(0, 7)}`);
    expect(cal.status).toBe(200);
    expect(cal.body.yearSummary.days).toBeGreaterThan(20);
    const trend = await call(admin, 'GET', '/api/attendance/trend?days=30');
    expect(trend.body.length).toBeGreaterThan(10);
  });
});

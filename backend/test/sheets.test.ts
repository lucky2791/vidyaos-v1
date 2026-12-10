import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, parentLogin } from './helpers.js';

describe('school report sheets', () => {
  let admin: string, teacher: string, accountant: string, parent: string, other: string;
  let section: string, examId: string, resultSection: string;
  const month = new Date().toISOString().slice(0, 7);

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    accountant = await login('accounts@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    const child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    section = (await call(admin, 'GET', `/api/students/${child.id}`)).body.sectionId;
    for (const exam of (await call(admin, 'GET', '/api/exams')).body) {
      const sheet = (await call(admin, 'GET', `/api/exams/${exam.id}`)).body.sheets.find((s: any) => s.entered > 0);
      if (sheet) { examId = exam.id; resultSection = sheet.sectionId; break; }
    }
  });
  afterAll(closeApp);

  const raw = async (token: string, url: string) => (await getApp()).inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });

  it('gives a month register with one column per day and totals that add up', async () => {
    const r = (await call(admin, 'GET', `/api/reports/register?sectionId=${section}&month=${month}`)).body;
    const t = r.tables[0];
    expect(t.rows.length).toBeGreaterThan(0);
    expect(t.columns.filter((c: any) => /^d\d\d$/.test(c.key)).length).toBeGreaterThanOrEqual(28);
    for (const row of t.rows) {
      const marked = Object.entries(row).filter(([k, v]) => /^d\d\d$/.test(k) && ['P', 'A', 'L', 'H'].includes(v as string)).length;
      expect(row.p + row.a + row.l + row.h).toBe(marked);
    }
  });

  it('ranks only students who passed, and counts every subject', async () => {
    const r = (await call(admin, 'GET', `/api/reports/results?examId=${examId}&sectionId=${resultSection}`)).body;
    const [marks, subjects] = r.tables;
    expect(marks.rows.length).toBeGreaterThan(0);
    expect(subjects.rows.length).toBe(marks.columns.filter((c: any) => /^s\d+$/.test(c.key)).length);
    for (const row of marks.rows) expect(row.rank === '').toBe(row.result !== 'Pass');
  });

  it('strength footer matches its rows', async () => {
    const t = (await call(admin, 'GET', '/api/reports/strength')).body.tables[0];
    expect(t.footer.total).toBe(t.rows.reduce((n: number, row: any) => n + row.total, 0));
    expect(t.footer.total).toBe(t.footer.boys + t.footer.girls + t.footer.other);
  });

  it('prints each report as PDF and CSV', async () => {
    const urls = [
      `/api/reports/register?sectionId=${section}&month=${month}`, `/api/reports/results?examId=${examId}&sectionId=${resultSection}`,
      '/api/reports/strength?', `/api/reports/staff-attendance?month=${month}`,
    ];
    for (const url of urls) {
      const pdf = await raw(admin, `${url}&format=pdf`);
      expect(pdf.statusCode, url).toBe(200);
      expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
      const csv = await raw(admin, `${url}&format=csv`);
      expect(csv.statusCode, url).toBe(200);
      expect(csv.body.split('\r\n').length).toBeGreaterThan(1);
    }
  });

  it('keeps people to what they may see', async () => {
    const reg = `/api/reports/register?sectionId=${section}&month=${month}`;
    expect((await call(parent, 'GET', reg)).status).toBe(403);
    expect((await call(other, 'GET', reg)).status).toBe(404);
    expect((await call(teacher, 'GET', '/api/reports/strength')).status).toBe(403);
    expect((await call(teacher, 'GET', `/api/reports/results?examId=${examId}&sectionId=${resultSection}`)).status).toBe(403);
    expect((await call(accountant, 'GET', `/api/reports/staff-attendance?month=${month}`)).status).toBe(403);
    expect((await call(admin, 'GET', `/api/reports/register?sectionId=${section}&month=2026-13`)).status).toBe(400);
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, parentLogin } from './helpers.js';

describe('report cards', () => {
  let admin: string, teacher: string, other: string, parent: string;
  let child: any, exam: any, draft: any, sectionId: string, otherSection: string;

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    sectionId = (await call(admin, 'GET', `/api/students/${child.id}`)).body.sectionId;
    const exams = (await call(admin, 'GET', '/api/exams')).body;
    exam = exams.find((e: any) => e.name === 'Half Yearly');
    draft = exams.find((e: any) => e.name === 'Annual');
    const mine = (await call(teacher, 'GET', '/api/homework/sections')).body[0].id;
    otherSection = mine === sectionId ? '' : sectionId;
  });
  afterAll(closeApp);

  const bulk = (token: string, examId: string, section = sectionId) => call(token, 'GET', `/api/exams/${examId}/report-cards.pdf?sectionId=${section}`);
  const mine = (token: string, examId: string) => call(token, 'GET', `/api/parent/children/${child.id}/results/${examId}/report-card.pdf`);

  it('gives the parent a PDF for a published exam only', async () => {
    const ok = await mine(parent, exam.id);
    expect(ok.status).toBe(200);
    expect(ok.headers['content-type']).toContain('application/pdf');
    expect(ok.raw.startsWith('%PDF')).toBe(true);
    expect((await mine(parent, draft.id)).status).toBe(404);
  });

  it('lets managers print a whole section, and nobody from outside', async () => {
    const ok = await bulk(admin, exam.id);
    expect(ok.status).toBe(200);
    expect(ok.raw.startsWith('%PDF')).toBe(true);
    expect((await bulk(admin, draft.id)).status).toBe(404);
    expect((await bulk(other, exam.id)).status).toBe(404);
    expect((await bulk(parent, exam.id)).status).toBe(403);
    // A teacher cannot print a class they are not the class teacher of.
    expect((await bulk(teacher, exam.id, otherSection)).status).toBe(404);
  });
});

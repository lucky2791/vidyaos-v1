import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CBSE_GRADING, bandProblem, gradeFor } from '../src/modules/exams/grading.domain.js';
import { call, closeApp, getApp, login, parentLogin, worker } from './helpers.js';

describe('grading rules', () => {
  it('grades CBSE bands on the rounded percentage', () => {
    expect(gradeFor(CBSE_GRADING, 91).grade).toBe('A1');
    expect(gradeFor(CBSE_GRADING, 90.4).grade).toBe('A2');
    expect(gradeFor(CBSE_GRADING, 90.5).grade).toBe('A1');
    expect(gradeFor(CBSE_GRADING, 33)).toEqual({ grade: 'D', passed: true });
    expect(gradeFor(CBSE_GRADING, 32)).toEqual({ grade: 'E', passed: false });
    expect(gradeFor({ ...CBSE_GRADING, mode: 'marks' }, 80).grade).toBeNull();
  });

  it('rejects unusable custom tables', () => {
    expect(bandProblem([])).toBeTruthy();
    expect(bandProblem([{ grade: 'A', minPercent: 50 }])).toMatch(/0%/);
    expect(bandProblem([{ grade: 'A', minPercent: 0 }, { grade: 'a', minPercent: 50 }])).toMatch(/once/);
    expect(bandProblem([{ grade: 'A', minPercent: 0 }, { grade: 'B', minPercent: 0 }])).toMatch(/same/);
    expect(bandProblem([{ grade: 'A', minPercent: 60 }, { grade: 'B', minPercent: 0 }])).toBeNull();
  });
});

describe('exams and marks', () => {
  let admin: string, teacher: string, accountant: string, parent: string, other: string;
  let child: any, childSection: string, examId: string, paper: any;
  const results = async () => (await call(parent, 'GET', `/api/parent/children/${child.id}/results`)).body;
  const sheet = () => `/api/exams/papers/${paper.paperId}/marks`;
  const save = (token: string, marks: number | null, absent = false) =>
    call(token, 'PUT', sheet(), { sectionId: childSection, entries: [{ studentId: child.id, marks, absent }] });

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    accountant = await login('accounts@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    const student = (await call(admin, 'GET', `/api/students/${child.id}`)).body;
    childSection = student.sectionId;
    examId = (await call(admin, 'POST', '/api/exams', { name: 'Unit Test 9' })).body.id;
    await call(admin, 'PUT', `/api/exams/${examId}/papers`, { classIds: [student.classId], subjects: [{ subject: 'Zoology', maxMarks: 50 }] });
    paper = (await call(admin, 'GET', `/api/exams/${examId}`)).body.sheets.find((s: any) => s.sectionId === childSection);
  });
  afterAll(closeApp);

  it('keeps marks with the right people and the right school', async () => {
    expect((await call(accountant, 'GET', '/api/exams')).status).toBe(403);
    expect((await call(parent, 'GET', '/api/exams')).status).toBe(403);
    expect((await call(teacher, 'POST', '/api/exams', { name: 'Mine' })).status).toBe(403);
    // The demo teacher neither leads this class nor teaches this subject.
    expect((await save(teacher, 10)).status).toBe(404);
    expect((await save(other, 10)).status).toBe(404);
    expect((await call(other, 'GET', `/api/exams/${examId}`)).status).toBe(404);
    expect((await call(other, 'POST', `/api/exams/${examId}/publish`)).status).toBe(404);
  });

  it('validates marks', async () => {
    expect((await call(admin, 'POST', `/api/exams/${examId}/publish`)).status).toBe(400);
    expect((await save(admin, 51)).status).toBe(400);
    expect((await save(admin, 10.3)).status).toBe(400);
    expect((await save(admin, -1)).status).toBe(400);
    expect((await save(admin, 45.5)).status).toBe(200);
    const read = await call(admin, 'GET', `${sheet()}?sectionId=${childSection}`);
    expect(read.body.students.find((s: any) => s.id === child.id)).toMatchObject({ marks: 45.5, absent: false });
  });

  it('hides marks until published, then locks them and tells parents', async () => {
    expect((await results()).some((r: any) => r.examId === examId)).toBe(false);
    expect((await call(admin, 'POST', `/api/exams/${examId}/publish`)).status).toBe(200);
    expect((await save(admin, 20)).status).toBe(409);
    expect((await call(admin, 'DELETE', `/api/exams/${examId}`)).status).toBe(409);
    const mine = (await results()).find((r: any) => r.examId === examId);
    expect(mine.total).toMatchObject({ marks: 45.5, maxMarks: 50, percent: 91, grade: 'A1', passed: true });
    const w = worker(await getApp());
    while ((await w.tick()) > 0);
    expect(JSON.stringify((await call(parent, 'GET', '/api/notifications')).body)).toContain('Unit Test 9 results are out');
  });

  it('keeps published grades when the school changes its grading table', async () => {
    const custom = { mode: 'custom', passPercent: 40, bands: [{ grade: 'Distinction', minPercent: 75 }, { grade: 'Pass', minPercent: 40 }, { grade: 'Fail', minPercent: 0 }] };
    expect((await call(teacher, 'PUT', '/api/grading', custom)).status).toBe(403);
    expect((await call(admin, 'PUT', '/api/grading', { ...custom, bands: custom.bands.slice(0, 2) })).status).toBe(400);
    expect((await call(admin, 'PUT', '/api/grading', custom)).status).toBe(200);
    expect((await results()).find((r: any) => r.examId === examId).total.grade).toBe('A1');
    expect((await call(other, 'GET', '/api/grading')).body.mode).toBe('cbse');
    // Unpublish and publish again: the new table now applies.
    await call(admin, 'POST', `/api/exams/${examId}/unpublish`);
    expect((await results()).some((r: any) => r.examId === examId)).toBe(false);
    expect((await save(admin, null, true)).status).toBe(200);
    await call(admin, 'POST', `/api/exams/${examId}/publish`);
    const mine = (await results()).find((r: any) => r.examId === examId);
    expect(mine.subjects[0]).toMatchObject({ absent: true, grade: null, passed: false });
    expect(mine.total).toMatchObject({ marks: 0, grade: 'Fail', passed: false });
    await call(admin, 'PUT', '/api/grading', { mode: 'cbse', passPercent: 33, bands: [] });
  });
});

describe('subject parts and class groups', () => {
  let admin: string, parent: string, child: any, student: any, examId: string, paperId: string;
  const subjects = (list: unknown[]) => call(admin, 'PUT', `/api/exams/${examId}/papers`, { classIds: [student.classId], subjects: list });
  const save = (entry: Record<string, unknown>) =>
    call(admin, 'PUT', `/api/exams/papers/${paperId}/marks`, { sectionId: student.sectionId, entries: [{ studentId: child.id, absent: false, ...entry }] });
  const parts = [{ name: 'Theory', max: 80 }, { name: 'Internal', max: 20 }];
  const rules = { mode: 'cbse', passPercent: 33, bands: [] };

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    student = (await call(admin, 'GET', `/api/students/${child.id}`)).body;
    examId = (await call(admin, 'POST', '/api/exams', { name: 'Term Parts' })).body.id;
  });
  afterAll(async () => {
    // Hidden again, so other test files do not count these marks.
    await call(admin, 'POST', `/api/exams/${examId}/unpublish`);
    await call(admin, 'PUT', '/api/grading', { ...rules, groups: [] });
    await closeApp();
  });

  it('adds up the parts and refuses a wrong split', async () => {
    expect((await subjects([{ subject: 'Botany', maxMarks: 90, parts }])).status).toBe(400);
    expect((await subjects([{ subject: 'Botany', maxMarks: 100, parts }])).status).toBe(200);
    paperId = (await call(admin, 'GET', `/api/exams/${examId}`)).body.sheets.find((s: any) => s.sectionId === student.sectionId).paperId;
    expect((await save({ marks: 50 })).status).toBe(400);
    expect((await save({ marks: null, parts: [30, null] })).status).toBe(400);
    expect((await save({ marks: null, parts: [30, 21] })).status).toBe(400);
    expect((await save({ marks: null, parts: [30, 8] })).status).toBe(200);
    const sheet = (await call(admin, 'GET', `/api/exams/papers/${paperId}/marks?sectionId=${student.sectionId}`)).body;
    expect(sheet.parts).toEqual(parts);
    expect(sheet.students.find((s: any) => s.id === child.id)).toMatchObject({ parts: [30, 8] });
    expect(Number(sheet.students.find((s: any) => s.id === child.id).marks)).toBe(38);
    // The split cannot change once marks are in, but leaving it out keeps it.
    expect((await subjects([{ subject: 'Botany', maxMarks: 100, parts: [] }])).status).toBe(409);
    expect((await subjects([{ subject: 'Botany', maxMarks: 100 }])).status).toBe(200);
  });

  it('grades a class by its group, in results and in promotion', async () => {
    const grade = (await call(admin, 'GET', '/api/classes')).body.find((c: any) => c.id === student.classId).grade;
    const group = { name: 'Mine', fromGrade: grade, toGrade: grade, mode: 'custom', passPercent: 40, bands: [{ grade: 'Star', minPercent: 0 }] };
    expect((await call(admin, 'PUT', '/api/grading', { ...rules, groups: [group, { ...group, name: 'Two' }] })).status).toBe(400);
    expect((await call(admin, 'PUT', '/api/grading', { ...rules, groups: [group] })).status).toBe(200);
    // A save without groups, as an older app sends, keeps them.
    expect((await call(admin, 'PUT', '/api/grading', rules)).body.groups).toHaveLength(1);
    expect((await call(admin, 'POST', `/api/exams/${examId}/publish`)).status).toBe(200);
    const result = (await call(parent, 'GET', `/api/parent/children/${child.id}/results`)).body.find((r: any) => r.examId === examId);
    // 38% passes at the school's 33 but not at this group's 40.
    expect(result.subjects[0]).toMatchObject({ grade: 'Star', passed: false });
    expect(result.subjects[0].parts).toMatchObject([{ name: 'Theory', marks: 30 }, { name: 'Internal', marks: 8 }]);
    const promotion = (await call(admin, 'GET', `/api/academic/promotion?sectionId=${student.sectionId}`)).body;
    expect(promotion.rules.passPercent).toBe(40);
    expect(promotion.items.find((i: any) => i.studentId === child.id).failedPapers).toBeGreaterThanOrEqual(1);
    const pdf = await call(admin, 'GET', `/api/exams/${examId}/report-cards.pdf?sectionId=${student.sectionId}`);
    expect(pdf.status).toBe(200);
  });
});

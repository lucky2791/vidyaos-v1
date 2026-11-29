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

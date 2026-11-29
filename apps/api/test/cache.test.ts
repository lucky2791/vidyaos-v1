import { afterAll, describe, expect, it } from 'vitest';
import { SchoolCache } from '../src/core/cache.js';
import { call, closeApp, login } from './helpers.js';

describe('school cache', () => {
  it('shares one computation, separates schools, and forgets on clear or failure', async () => {
    const cache = new SchoolCache(60_000);
    let runs = 0;
    const load = async () => ++runs;
    expect(await Promise.all([cache.get('a', 'k', load), cache.get('a', 'k', load)])).toEqual([1, 1]);
    expect(await cache.get('b', 'k', load)).toBe(2);
    cache.clear('a');
    expect(await cache.get('a', 'k', load)).toBe(3);
    expect(await cache.get('b', 'k', load)).toBe(2);
    await expect(cache.get('a', 'bad', () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(await cache.get('a', 'bad', load)).toBe(4);
  });
});

describe('dashboard stays fresh', () => {
  afterAll(closeApp);

  it('shows a new student right after admission, and never mixes roles', async () => {
    const admin = await login('admin@kvp.school');
    const teacher = await login('teacher@kvp.school');
    const first = (await call(admin, 'GET', '/api/dashboard')).body;
    const mine = (await call(teacher, 'GET', '/api/dashboard')).body;
    expect(mine.fees).toBeUndefined();
    expect(mine.attendance.sectionsTotal).toBeLessThan(first.attendance.sectionsTotal);

    const classes = (await call(admin, 'GET', '/api/classes')).body;
    const made = await call(admin, 'POST', '/api/students', {
      admissionNo: 'KVP/2026/9900', firstName: 'Cache', lastName: 'Check', gender: 'M', sectionId: classes[0].sections[0].id,
      guardians: [{ name: 'Cache Parent', phone: '9876511111', relation: 'Father' }],
    });
    expect(made.status).toBe(201);
    const after = (await call(admin, 'GET', '/api/dashboard')).body;
    expect(after.students.active).toBe(first.students.active + 1);
  });
});

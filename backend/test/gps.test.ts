import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { distanceM, placeProblem } from '../src/modules/hr/gps.domain.js';
import { call, closeApp, login, parentLogin } from './helpers.js';

const school = { lat: 25.2677, lng: 82.9913 };
const here = { lat: 25.2678, lng: 82.9913, accuracy: 10, mocked: false };

describe('phone check-in rules', () => {
  it('measures metres', () => {
    expect(distanceM(school, school)).toBe(0);
    expect(distanceM(school, { lat: school.lat + 0.001, lng: school.lng })).toBeGreaterThan(105);
    expect(distanceM(school, { lat: school.lat + 0.001, lng: school.lng })).toBeLessThan(118);
  });

  it('refuses a fake, vague or far away reading', () => {
    expect(placeProblem(school, 150, here)).toBeNull();
    expect(placeProblem(school, 150, { ...here, mocked: true })).toContain('fake');
    expect(placeProblem(school, 150, { ...here, accuracy: 400 })).toContain('not clear');
    expect(placeProblem(school, 150, { ...here, lat: school.lat + 0.01 })).toContain('from school');
  });
});

describe('phone attendance', () => {
  let admin: string, teacher: string, accountant: string, parent: string;
  const punch = (token: string, kind: 'in' | 'out', extra: object = {}) => call(token, 'POST', '/api/hr/gps/punch', { kind, ...here, deviceId: 'phone-teacher-1', ...extra });
  const rules = { enabled: true, ...school, radiusM: 150, lateAfter: '', checkOut: true, oneDevice: true };

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    accountant = await login('accounts@kvp.school');
    parent = await parentLogin();
  });
  afterAll(closeApp);

  it('is off until the school switches it on', async () => {
    expect((await call(teacher, 'GET', '/api/hr/gps/me')).body.enabled).toBe(false);
    expect((await punch(teacher, 'in')).status).toBe(403);
    expect((await call(teacher, 'PUT', '/api/hr/gps/settings', rules)).status).toBe(403);
    expect((await call(admin, 'PUT', '/api/hr/gps/settings', { ...rules, lat: null })).status).toBe(400);
    expect((await call(admin, 'PUT', '/api/hr/gps/settings', rules)).status).toBe(200);
  });

  it('checks in once, at school, and marks the day', async () => {
    expect((await punch(teacher, 'out')).status).toBe(409);
    expect((await punch(teacher, 'in', { lat: school.lat + 0.02 })).status).toBe(400);
    const done = await punch(teacher, 'in');
    expect(done.status).toBe(200);
    expect(['P', 'L', 'A', 'H']).toContain(done.body.status);
    expect((await punch(teacher, 'in')).status).toBe(409);
    expect((await punch(teacher, 'out')).status).toBe(200);
    expect((await punch(teacher, 'out')).status).toBe(409);
    const me = (await call(teacher, 'GET', '/api/hr/gps/me')).body;
    expect(me.inTime).toBeTruthy();
    expect(me.outTime).toBeTruthy();
  });

  it('keeps one phone to one person, until the office resets it', async () => {
    expect((await punch(teacher, 'out', { deviceId: 'some-other-phone' })).status).toBe(403);
    expect((await punch(accountant, 'in')).status).toBe(403);
    expect((await punch(parent, 'in')).status).toBe(403);
    const board = (await call(admin, 'GET', '/api/hr/gps/settings')).body;
    expect(board.today.length).toBe(1);
    expect((await call(admin, 'DELETE', `/api/hr/gps/devices/${board.phones[0].userId}`)).status).toBe(200);
    expect((await punch(accountant, 'in')).status).toBe(200);
  });
});

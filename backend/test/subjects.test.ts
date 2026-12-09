import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, ownerDb, parentLogin } from './helpers.js';

const owner = ownerDb();

describe('subject master and setup checklist', () => {
  let admin: string, teacher: string, other: string, parent: string, mine: string[], theirs: string;

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    mine = (await call(admin, 'GET', '/api/classes')).body.slice(0, 2).map((c: any) => c.id);
    theirs = (await call(other, 'GET', '/api/classes')).body[0].id;
    await owner.sql`delete from subjects`;
  });
  afterAll(async () => { await owner.sql`delete from subjects`; await owner.close(); await closeApp(); });

  const list = async (token = admin) => (await call(token, 'GET', '/api/subjects')).body;

  it('is written once by the admin, whatever the capitals, and read by teachers', async () => {
    expect((await call(teacher, 'POST', '/api/subjects', { names: ['Art'] })).status).toBe(403);
    expect((await call(parent, 'GET', '/api/subjects')).status).toBe(403);
    expect((await call(admin, 'POST', '/api/subjects', { names: ['Mathematics', 'English'], classIds: mine })).status).toBe(201);
    expect((await call(admin, 'POST', '/api/subjects', { names: ['mathematics'] })).status).toBe(201);
    const all = await list(teacher);
    expect(all.map((s: any) => s.name)).toEqual(['English', 'Mathematics']);
    expect(all[1].classIds.sort()).toEqual([...mine].sort());
    expect(await list(other)).toEqual([]);
  });

  it('keeps each school to its own subjects and classes', async () => {
    const [english] = await list();
    expect((await call(admin, 'POST', '/api/subjects', { names: ['Art'], classIds: [theirs] })).status).toBe(404);
    expect((await call(admin, 'PUT', `/api/subjects/${english.id}`, { classIds: [theirs] })).status).toBe(404);
    expect((await call(other, 'PUT', `/api/subjects/${english.id}`, { classIds: [theirs] })).status).toBe(404);
    expect((await call(other, 'DELETE', `/api/subjects/${english.id}`)).status).toBe(404);
    expect((await call(admin, 'PUT', `/api/subjects/${english.id}`, { classIds: [mine[0]] })).status).toBe(200);
    expect((await list())[0].classIds).toEqual([mine[0]]);
    expect((await call(admin, 'DELETE', `/api/subjects/${english.id}`)).status).toBe(200);
    expect(await list()).toHaveLength(1);
  });

  it('can be filled from what the school has already entered', async () => {
    const r = await call(admin, 'POST', '/api/subjects/collect');
    expect(r.status).toBe(200);
    expect(r.body.added).toBeGreaterThan(0);
    const all = await list();
    expect(all.some((s: any) => s.classIds.length > 0)).toBe(true);
    expect((await call(admin, 'POST', '/api/subjects/collect')).body.added).toBe(0);
  });

  it('shows the admin what is still to be entered', async () => {
    expect((await call(teacher, 'GET', '/api/setup/checklist')).status).toBe(403);
    const r = await call(admin, 'GET', '/api/setup/checklist');
    expect(r.body).toMatchObject({ year: expect.any(String), logo: expect.any(Boolean) });
    for (const key of ['classes', 'sections', 'subjects', 'staff', 'students']) expect(r.body[key]).toBeGreaterThan(0);
  });
});

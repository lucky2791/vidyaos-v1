import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, parentLogin, worker } from './helpers.js';

describe('parent and school messages', () => {
  let admin: string, teacher: string, accountant: string, parent: string, other: string, child: any;
  const mine = () => `/api/parent/children/${child.id}/messages`;
  const theirs = () => `/api/messages/students/${child.id}`;
  const unread = async () => (await call(admin, 'GET', '/api/messages/threads')).body.find((t: any) => t.studentId === child.id)?.unread;

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    accountant = await login('accounts@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
  });
  afterAll(closeApp);

  it('delivers a parent message, counts it unread, and clears it on reading', async () => {
    expect((await call(parent, 'POST', mine(), { body: '   ' })).status).toBe(400);
    expect((await call(parent, 'POST', mine(), { body: 'Aarav will come late tomorrow.' })).status).toBe(201);
    expect(await unread()).toBe(1);
    const thread = await call(admin, 'GET', theirs());
    expect(thread.body.items.at(-1)).toMatchObject({ body: 'Aarav will come late tomorrow.', fromParent: true });
    expect(await unread()).toBe(0);
  });

  it('delivers the reply and notifies the parent', async () => {
    expect((await call(admin, 'POST', theirs(), { body: 'Noted, thank you.' })).status).toBe(201);
    const w = worker(await getApp());
    while ((await w.tick()) > 0);
    expect(JSON.stringify((await call(parent, 'GET', '/api/notifications')).body)).toContain('sent a message');
    expect((await call(parent, 'GET', mine())).body.map((m: any) => m.body)).toEqual(['Aarav will come late tomorrow.', 'Noted, thank you.']);
  });

  it('keeps the conversation private', async () => {
    // The demo teacher is class teacher of a different section.
    expect((await call(teacher, 'GET', theirs())).status).toBe(404);
    expect((await call(teacher, 'GET', '/api/messages/threads')).body.some((t: any) => t.studentId === child.id)).toBe(false);
    expect((await call(accountant, 'GET', theirs())).status).toBe(403);
    expect((await call(parent, 'GET', theirs())).status).toBe(403);
    expect((await call(other, 'GET', theirs())).status).toBe(404);
    expect((await call(other, 'POST', theirs(), { body: 'hello' })).status).toBe(404);
    expect((await call(other, 'GET', '/api/messages/threads')).body).toEqual([]);
    const stranger = (await call(admin, 'GET', '/api/students?pageSize=1&sort=name')).body.items[0];
    expect((await call(parent, 'GET', `/api/parent/children/${stranger.id}/messages`)).status).toBe(404);
  });
});

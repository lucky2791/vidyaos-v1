import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, ownerDb, parentLogin } from './helpers.js';

const owner = ownerDb();
// The school's day is the Indian one, which can already be tomorrow in UTC.
const daysAgo = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() - n * 86_400_000));

describe('library', () => {
  let admin: string, teacher: string, other: string, parent: string, child: any, accession: string[];

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    await owner.sql`delete from library_books`;
    const made = await call(admin, 'POST', '/api/library/books', { title: 'Wings of Fire', author: 'A. P. J. Abdul Kalam', copies: 4, shelf: 'F-3' });
    expect(made.status).toBe(201);
    accession = made.body.accessionNos;
  });
  afterAll(async () => { await owner.close(); await closeApp(); });

  it('numbers copies one after another and keeps the catalogue private to the school', async () => {
    expect(accession).toEqual(['LIB-00001', 'LIB-00002', 'LIB-00003', 'LIB-00004']);
    const list = await call(admin, 'GET', '/api/library/books?q=wings');
    expect(list.body.items[0]).toMatchObject({ title: 'Wings of Fire', copies: 4, available: 4 });
    expect((await call(other, 'GET', '/api/library/books')).body.items).toEqual([]);
    expect((await call(teacher, 'GET', '/api/library/books')).status).toBe(403);
    expect((await call(parent, 'GET', '/api/library/books')).status).toBe(403);
  });

  it('issues, blocks a double issue and enforces the limit of three', async () => {
    const issue = (no: string) => call(admin, 'POST', '/api/library/loans', { studentId: child.id, accessionNo: no });
    expect((await issue('LIB-00001')).status).toBe(201);
    expect((await issue('lib-00001')).status).toBe(409);
    expect((await issue('LIB-00002')).status).toBe(201);
    expect((await issue('LIB-00003')).status).toBe(201);
    expect((await issue('LIB-00004')).status).toBe(409);
    expect((await issue('LIB-99999')).status).toBe(404);
    const m = await call(admin, 'GET', `/api/library/members/${child.id}`);
    expect(m.body.out).toHaveLength(3);
    expect(m.body.finesPaise).toBe(0);
  });

  it('lets the parent see the loans and renew once on time, not across children', async () => {
    const view = await call(parent, 'GET', `/api/parent/children/${child.id}/library`);
    expect(view.status).toBe(200);
    expect(view.body.out).toHaveLength(3);
    const loan = view.body.out[0];
    const renewed = await call(parent, 'POST', `/api/parent/children/${child.id}/library/${loan.id}/renew`);
    expect(renewed.status).toBe(200);
    expect(renewed.body.dueOn > loan.dueOn).toBe(true);
    expect((await call(parent, 'POST', `/api/parent/children/${child.id}/library/${loan.id}/renew`)).status).toBe(200);
    expect((await call(parent, 'POST', `/api/parent/children/${child.id}/library/${loan.id}/renew`)).status).toBe(409);
    expect((await call(parent, 'GET', '/api/parent/children/00000000-0000-4000-8000-000000000000/library')).status).toBe(404);
  });

  it('works out fines for overdue books, blocks new issues and settles after return', async () => {
    const out = (await call(admin, 'GET', `/api/library/members/${child.id}`)).body.out;
    await owner.sql`update library_loans set due_on = ${daysAgo(3)}, issued_on = ${daysAgo(17)}, renewals = 0 where id = ${out[0].id}`;
    const overdue = await call(admin, 'GET', '/api/library/overdue');
    expect(overdue.body.total).toBe(1);
    expect(overdue.body.items[0]).toMatchObject({ overdueDays: 3, finePaise: 600 });
    expect(overdue.body.finesPaise).toBe(600);
    expect((await call(parent, 'POST', `/api/parent/children/${child.id}/library/${out[0].id}/renew`)).status).toBe(409);
    // Free copy 4 is not issued to a student with an overdue book.
    expect((await call(admin, 'POST', '/api/library/loans', { studentId: child.id, accessionNo: 'LIB-00004' })).status).toBe(409);
    // The fine cannot be settled while the book is still out.
    expect((await call(admin, 'POST', `/api/library/loans/${out[0].id}/fine`, { action: 'collect' })).status).toBe(400);
    const back = await call(admin, 'POST', `/api/library/loans/${out[0].id}/return`);
    expect(back.body.finePaise).toBe(600);
    expect((await call(admin, 'POST', `/api/library/loans/${out[0].id}/return`)).status).toBe(409);
    expect((await call(admin, 'GET', `/api/library/members/${child.id}`)).body.finesPaise).toBe(600);
    expect((await call(admin, 'POST', `/api/library/loans/${out[0].id}/fine`, { action: 'collect' })).status).toBe(200);
    expect((await call(admin, 'POST', `/api/library/loans/${out[0].id}/fine`, { action: 'waive' })).status).toBe(400);
    expect((await call(admin, 'GET', `/api/library/members/${child.id}`)).body.finesPaise).toBe(0);
    expect((await call(admin, 'GET', '/api/library/books')).body.items[0].available).toBe(2);
  });

  it('caps a fine at one hundred rupees', async () => {
    const out = (await call(admin, 'GET', `/api/library/members/${child.id}`)).body.out;
    await owner.sql`update library_loans set due_on = ${daysAgo(90)}, issued_on = ${daysAgo(104)} where id = ${out[0].id}`;
    expect((await call(admin, 'POST', `/api/library/loans/${out[0].id}/return`)).body.finePaise).toBe(10_000);
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, ownerDb, parentLogin } from './helpers.js';

const owner = ownerDb();
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

describe('library ISBN and stock audit', () => {
  let admin: string, teacher: string, other: string, book: any, nos: string[];

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    other = await login('admin@gvc.school');
    await owner.sql`delete from library_audits`;
    await owner.sql`delete from library_books`;
    const made = await call(admin, 'POST', '/api/library/books', { title: 'Malgudi Days', isbn: '978-81-85986-17-3', copies: 3 });
    expect(made.status).toBe(201);
    book = made.body;
    nos = made.body.accessionNos;
  });
  afterAll(async () => { await owner.sql`delete from library_audits`; await owner.sql`delete from library_books`; await closeApp(); });

  it('finds a book by a scanned ISBN, refuses a duplicate and adds copies instead', async () => {
    const hit = await call(admin, 'GET', '/api/library/books/isbn/9788185986173');
    expect(hit.body.book).toMatchObject({ title: 'Malgudi Days', copies: 3 });
    expect((await call(admin, 'GET', '/api/library/books/isbn/9780000000000')).body.book).toBeNull();
    expect((await call(admin, 'POST', '/api/library/books', { title: 'Malgudi Days again', isbn: '978-81-85986-17-3' })).status).toBe(409);
    const more = await call(admin, 'POST', `/api/library/books/${book.id}/copies`, { copies: 2 });
    expect(more.status).toBe(201);
    expect(more.body.accessionNos).toEqual(['LIB-00004', 'LIB-00005']);
    expect((await call(other, 'POST', `/api/library/books/${book.id}/copies`, { copies: 1 })).status).toBe(404);
    expect((await call(teacher, 'GET', '/api/library/books/isbn/9788185986173')).status).toBe(403);
    nos = [...nos, ...more.body.accessionNos];
  });

  it('runs a stock audit: scan, see what is missing, mark it lost, and find it again', async () => {
    expect((await call(admin, 'GET', '/api/library/audits/current')).body.audit).toBeNull();
    const a = await call(admin, 'POST', '/api/library/audits');
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ status: 'open', onShelf: 5, found: 0, missingCount: 5 });
    expect((await call(admin, 'POST', '/api/library/audits')).status).toBe(409);
    expect((await call(other, 'POST', `/api/library/audits/${a.body.id}/scan`, { accessionNo: nos[0] })).status).toBe(404);

    for (const no of nos.slice(0, 3)) expect((await call(admin, 'POST', `/api/library/audits/${a.body.id}/scan`, { accessionNo: no })).status).toBe(200);
    expect((await call(admin, 'POST', `/api/library/audits/${a.body.id}/scan`, { accessionNo: nos[0] })).status).toBe(200); // scanning twice is harmless
    expect((await call(admin, 'POST', `/api/library/audits/${a.body.id}/scan`, { accessionNo: 'LIB-99999' })).status).toBe(404);

    const cur = (await call(admin, 'GET', '/api/library/audits/current')).body.audit;
    expect(cur).toMatchObject({ found: 3, missingCount: 2 });
    expect(cur.missing.map((m: any) => m.accessionNo)).toEqual(nos.slice(3));

    const closed = await call(admin, 'POST', `/api/library/audits/${a.body.id}/close`, { markLost: true });
    expect(closed.body).toMatchObject({ missing: 2, markedLost: 2 });
    expect((await call(admin, 'POST', `/api/library/audits/${a.body.id}/close`, {})).status).toBe(409);
    expect((await call(admin, 'POST', `/api/library/audits/${a.body.id}/scan`, { accessionNo: nos[0] })).status).toBe(409);
    const copies = await owner.sql`select status from library_copies where accession_no = ${nos[3]!}`;
    expect(copies[0]!.status).toBe('lost');

    // The next audit finds a copy that had been marked lost, and puts it back on the shelf.
    const b = await call(admin, 'POST', '/api/library/audits');
    expect(b.body.lost).toBe(2);
    const found = await call(admin, 'POST', `/api/library/audits/${b.body.id}/scan`, { accessionNo: nos[3] });
    expect(found.body.warning).toMatch(/found/);
    await call(admin, 'POST', `/api/library/audits/${b.body.id}/close`, {});
    expect((await owner.sql`select status from library_copies where accession_no = ${nos[3]!}`)[0]!.status).toBe('available');
  });
});

describe('canteen pre-orders', () => {
  let admin: string, teacher: string, other: string, accountant: string, kid: any, item: any;

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    accountant = await login('accounts@kvp.school');
    other = await login('admin@gvc.school');
    kid = (await call(admin, 'GET', '/api/students?pageSize=1')).body.items[0];
    await owner.sql`delete from canteen_items`;
    item = (await call(admin, 'POST', '/api/canteen/items', { name: 'Veg sandwich', pricePaise: 3000, stock: 5 })).body;
  });
  afterAll(async () => { await owner.sql`delete from canteen_items`; });

  it('takes pre-orders, shows a prep list and moves them through the queue', async () => {
    expect((await call(accountant, 'GET', '/api/canteen/preorders')).status).toBe(403);
    expect((await call(admin, 'POST', '/api/canteen/preorders', { studentId: kid.id, itemId: item.id, forDate: '2020-01-01' })).status).toBe(400);
    expect((await call(other, 'POST', '/api/canteen/preorders', { studentId: kid.id, itemId: item.id })).status).toBe(404);
    const a = await call(admin, 'POST', '/api/canteen/preorders', { studentId: kid.id, itemId: item.id, qty: 2 });
    const b = await call(admin, 'POST', '/api/canteen/preorders', { studentId: kid.id, itemId: item.id, qty: 4 });
    expect(a.status).toBe(201);

    const q = (await call(admin, 'GET', `/api/canteen/preorders?date=${today()}`)).body;
    expect(q.items).toHaveLength(2);
    expect(q.prep).toEqual([{ item: 'Veg sandwich', qty: 6 }]);
    expect(q.items[0]).toMatchObject({ qty: 2, amountPaise: 6000 });

    expect((await call(admin, 'POST', `/api/canteen/preorders/${a.body.id}/status`, { status: 'ready' })).status).toBe(200);
    expect((await call(admin, 'POST', `/api/canteen/preorders/${a.body.id}/status`, { status: 'ready' })).status).toBe(409);
    // 4 asked, but 5 - 2 collected = 3 left.
    expect((await call(admin, 'POST', `/api/canteen/preorders/${a.body.id}/status`, { status: 'collected' })).status).toBe(200);
    expect((await call(admin, 'POST', `/api/canteen/preorders/${b.body.id}/status`, { status: 'collected' })).status).toBe(400);
    expect((await call(admin, 'POST', `/api/canteen/preorders/${b.body.id}/status`, { status: 'cancelled' })).status).toBe(200);

    const sum = (await call(admin, 'GET', '/api/canteen/summary')).body;
    expect(sum.totalPaise).toBe(6000);
    expect((await call(admin, 'GET', '/api/canteen/items')).body.items[0].stock).toBe(3);
    expect((await call(teacher, 'GET', '/api/canteen/preorders')).status).toBe(403);
  });
});

describe('sports achievements', () => {
  let admin: string, teacher: string, other: string, parent: string, kids: any[], house: any;

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    kids = (await call(parent, 'GET', '/api/parent/home')).body.children;
    await owner.sql`delete from achievements`;
    await owner.sql`delete from houses`;
    house = (await call(admin, 'POST', '/api/sports/houses', { name: 'Ashoka' })).body;
  });
  afterAll(async () => { await owner.sql`delete from achievements`; await owner.sql`delete from houses`; });

  it('records a prize, adds house points and shows it to the parent', async () => {
    const kid = kids[0];
    expect((await call(admin, 'POST', '/api/sports/achievements', { studentId: kid.id, title: 'District chess', housePoints: 10 })).status).toBe(400); // no house yet
    expect((await call(other, 'POST', '/api/sports/achievements', { studentId: kid.id, title: 'x1' })).status).toBe(404);
    expect((await call(admin, 'POST', '/api/sports/achievements', { studentId: kid.id, title: 'Future cup', onDate: '2999-01-01' })).status).toBe(400);
    await call(admin, 'PUT', `/api/sports/students/${kid.id}/house`, { houseId: house.id });
    const made = await call(teacher, 'POST', '/api/sports/achievements', { studentId: kid.id, title: 'District chess', level: 'district', position: '1st', housePoints: 10 });
    expect(made.status).toBe(201);
    expect(made.body.houseTotal).toBe(10);
    expect((await call(admin, 'POST', '/api/sports/achievements', { studentId: kid.id, title: 'Quiz', level: 'galaxy' })).status).toBe(400);

    const list = (await call(admin, 'GET', `/api/sports/achievements?studentId=${kid.id}`)).body.items;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: 'District chess', level: 'district', position: '1st' });
    const mine = (await call(parent, 'GET', `/api/parent/children/${kid.id}/activities`)).body;
    expect(mine.achievements).toHaveLength(1);
    expect(mine.achievements[0]).toMatchObject({ title: 'District chess', position: '1st' });
  });
});

describe('school switches parts of the product on and off', () => {
  let admin: string, teacher: string, other: string, parent: string, planKey: string, planWas: string[];

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    planKey = (await call(admin, 'GET', '/api/school')).body.plan;
    planWas = (await owner.sql`select excluded_modules from plans where key = ${planKey}`)[0]!.excludedModules as string[];
    await owner.sql`update plans set excluded_modules = array['transport'] where key = ${planKey}`;
  });
  afterAll(async () => {
    await owner.sql`update schools set disabled_modules = '{}'`;
    await owner.sql`update plans set excluded_modules = ${planWas} where key = ${planKey}`;
  });

  it('lets the school admin turn a part off, which stops it for everyone in the school', async () => {
    const list = (await call(admin, 'GET', '/api/school/modules')).body.items;
    expect(list.find((m: any) => m.key === 'library')).toMatchObject({ inPlan: true, enabled: true });
    expect(list.find((m: any) => m.key === 'transport')).toMatchObject({ inPlan: false, enabled: false });

    expect((await call(teacher, 'PUT', '/api/school/modules', { off: ['library'] })).status).toBe(403);
    expect((await call(admin, 'PUT', '/api/school/modules', { off: ['nonsense'] })).status).toBe(400);
    const done = await call(admin, 'PUT', '/api/school/modules', { off: ['library', 'canteen', 'transport'] });
    expect(done.status).toBe(200);
    expect(done.body.items.filter((m: any) => !m.enabled).map((m: any) => m.key).sort()).toEqual(['canteen', 'library', 'transport']);

    const blocked = await call(admin, 'GET', '/api/library/books');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('MODULE_OFF');
    expect((await call(admin, 'GET', '/api/canteen/items')).status).toBe(403);
    const kid = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    expect((await call(parent, 'GET', `/api/parent/children/${kid.id}/library`)).body.error.code).toBe('MODULE_OFF');
    expect((await call(admin, 'GET', '/api/sports/houses')).status).toBe(200); // not switched off
    expect((await call(other, 'GET', '/api/library/books')).status).toBe(200); // another school is untouched

    const me = (await call(admin, 'GET', '/api/auth/me')).body;
    expect(me.excludedModules).toEqual(expect.arrayContaining(['library', 'canteen', 'transport']));

    // A part the plan leaves out cannot be switched back on by the school.
    await call(admin, 'PUT', '/api/school/modules', { off: [] });
    expect((await call(admin, 'GET', '/api/school/modules')).body.items.find((m: any) => m.key === 'transport').enabled).toBe(false);
    expect((await call(admin, 'GET', '/api/library/books')).status).toBe(200);
  });
});

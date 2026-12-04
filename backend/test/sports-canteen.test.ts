import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, ownerDb, parentLogin } from './helpers.js';

const owner = ownerDb();
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

describe('sports and activities', () => {
  let admin: string, teacher: string, accountant: string, other: string, parent: string, kids: any[], red: any, blue: any, club: any;

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    accountant = await login('accounts@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    kids = (await call(admin, 'GET', '/api/students?pageSize=3')).body.items;
    await owner.sql`delete from houses`;
    await owner.sql`delete from clubs`;
    await owner.sql`delete from fixtures`;
  });
  afterAll(closeApp);

  it('lets teachers and admins in, and nobody else', async () => {
    expect((await call(teacher, 'GET', '/api/sports/houses')).status).toBe(200);
    expect((await call(accountant, 'GET', '/api/sports/houses')).status).toBe(403);
    expect((await call(parent, 'GET', '/api/sports/houses')).status).toBe(403);
  });

  it('awards points to the student\'s house and ranks houses', async () => {
    red = (await call(admin, 'POST', '/api/sports/houses', { name: 'Raman', color: '#dc2626' })).body;
    blue = (await call(admin, 'POST', '/api/sports/houses', { name: 'Tagore', color: '#2d5bff' })).body;
    expect((await call(admin, 'POST', '/api/sports/houses', { name: 'raman' })).status).toBe(409);
    expect((await call(admin, 'POST', '/api/sports/points', { studentId: kids[0].id, points: 25, reason: '1st in event' })).status).toBe(400);
    expect((await call(admin, 'PUT', `/api/sports/students/${kids[0].id}/house`, { houseId: red.id })).status).toBe(200);
    expect((await call(admin, 'PUT', `/api/sports/students/${kids[1].id}/house`, { houseId: blue.id })).status).toBe(200);
    const a = await call(teacher, 'POST', '/api/sports/points', { studentId: kids[0].id, points: 25, reason: '1st in event', event: 'Chess final' });
    expect(a.status).toBe(201);
    expect(a.body.houseTotal).toBe(25);
    await call(admin, 'POST', '/api/sports/points', { studentId: kids[1].id, points: 10, reason: 'Sportsmanship' });
    expect((await call(admin, 'POST', '/api/sports/points', { studentId: kids[1].id, points: 0, reason: 'x' })).status).toBe(400);
    const board = (await call(admin, 'GET', '/api/sports/houses')).body;
    expect(board.map((h: any) => [h.name, h.points])).toEqual([['Raman', 25], ['Tagore', 10]]);
    expect((await call(admin, 'GET', `/api/sports/students/${kids[0].id}/house`)).body).toMatchObject({ pointsAdded: 25, house: { name: 'Raman' } });
    expect((await call(other, 'GET', '/api/sports/houses')).body).toEqual([]);
    expect((await call(other, 'POST', '/api/sports/points', { studentId: kids[0].id, points: 5, reason: 'x' })).status).toBe(400);
  });

  it('keeps club attendance to members and works out the season percentage', async () => {
    club = (await call(teacher, 'POST', '/api/sports/clubs', { name: 'Chess club', venue: 'Room 12' })).body;
    await call(teacher, 'POST', `/api/sports/clubs/${club.id}/members`, { studentId: kids[0].id });
    await call(teacher, 'POST', `/api/sports/clubs/${club.id}/members`, { studentId: kids[1].id });
    const url = `/api/sports/clubs/${club.id}/attendance`;
    const date = today();
    expect((await call(teacher, 'PUT', url, { date, marks: [{ studentId: kids[2].id, status: 'P' }] })).status).toBe(400);
    expect((await call(teacher, 'PUT', url, { date: '2999-01-01', marks: [{ studentId: kids[0].id, status: 'P' }] })).status).toBe(400);
    const saved = await call(teacher, 'PUT', url, { date, marks: [{ studentId: kids[0].id, status: 'P' }, { studentId: kids[1].id, status: 'A' }] });
    expect(saved.body).toEqual({ saved: 2, present: 1 });
    await call(teacher, 'PUT', url, { date, marks: [{ studentId: kids[1].id, status: 'L' }] });
    const view = (await call(teacher, 'GET', `${url}?date=${date}`)).body;
    expect(view.members).toHaveLength(2);
    expect(view.members.find((m: any) => m.id === kids[1].id).status).toBe('L');
    expect(view.seasonPercent).toBe(100);
    expect((await call(other, 'GET', url)).status).toBe(404);
  });

  it('lists upcoming fixtures and past results separately', async () => {
    await call(admin, 'POST', '/api/sports/fixtures', { title: 'U-14 Football', onDate: '2999-01-01', opponent: 'St. Francis' });
    const past = (await call(admin, 'POST', '/api/sports/fixtures', { title: 'U-17 Basketball', onDate: '2020-01-01' })).body;
    expect((await call(admin, 'PUT', `/api/sports/fixtures/${past.id}/result`, { result: 'Won 42–36' })).status).toBe(200);
    expect((await call(admin, 'GET', '/api/sports/fixtures')).body.map((f: any) => f.title)).toEqual(['U-14 Football']);
    expect((await call(admin, 'GET', '/api/sports/fixtures?when=results')).body[0]).toMatchObject({ title: 'U-17 Basketball', result: 'Won 42–36' });
  });
});

describe('canteen', () => {
  let admin: string, teacher: string, other: string, sandwich: any;

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    other = await login('admin@gvc.school');
    await owner.sql`delete from canteen_items`;
  });
  afterAll(async () => { await owner.close(); await closeApp(); });

  it('keeps stock, switches items off and refuses what is not available', async () => {
    expect((await call(teacher, 'GET', '/api/canteen/items')).status).toBe(403);
    sandwich = (await call(admin, 'POST', '/api/canteen/items', { name: 'Veg sandwich', pricePaise: 4000, stock: 12, healthy: true })).body;
    const lassi = (await call(admin, 'POST', '/api/canteen/items', { name: 'Lassi', pricePaise: 2500, stock: 5 })).body;
    expect((await call(admin, 'POST', '/api/canteen/items', { name: 'veg SANDWICH', pricePaise: 1 })).status).toBe(409);
    expect((await call(admin, 'POST', '/api/canteen/sales', { itemId: lassi.id, qty: 6 })).status).toBe(400);
    expect((await call(admin, 'PATCH', `/api/canteen/items/${lassi.id}`, { available: false })).status).toBe(200);
    expect((await call(admin, 'POST', '/api/canteen/sales', { itemId: lassi.id })).status).toBe(409);
    expect((await call(admin, 'PATCH', `/api/canteen/items/${lassi.id}`, {})).status).toBe(400);
    const list = (await call(admin, 'GET', '/api/canteen/items')).body;
    expect(list.reorder.map((r: any) => r.name)).toEqual(['Lassi']);
    expect((await call(other, 'GET', '/api/canteen/items')).body.items).toEqual([]);
  });

  it('adds up a day of sales', async () => {
    const a = await call(admin, 'POST', '/api/canteen/sales', { itemId: sandwich.id, qty: 2, method: 'wallet' });
    expect(a.body).toMatchObject({ amountPaise: 8000, left: 10 });
    await call(admin, 'POST', '/api/canteen/sales', { itemId: sandwich.id, qty: 1, method: 'cash' });
    const s = (await call(admin, 'GET', '/api/canteen/summary')).body;
    expect(s).toMatchObject({ totalPaise: 12000, orders: 2, walletPercent: 67, healthyPercent: 100 });
    expect(s.top[0]).toMatchObject({ name: 'Veg sandwich', sold: 3 });
    expect((await call(admin, 'GET', '/api/canteen/summary?date=2020-01-01')).body).toMatchObject({ totalPaise: 0, orders: 0 });
  });
});

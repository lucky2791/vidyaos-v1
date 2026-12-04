import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, login, ownerDb, parentLogin, worker, getApp } from './helpers.js';

const owner = ownerDb();

describe('store, purchasing and assets', () => {
  let admin: string, teacher: string, other: string, acid: any, paper: any, tubes: any, po: any, asset: any;
  beforeAll(async () => {
    admin = await login('admin@kvp.school'); teacher = await login('teacher@kvp.school'); other = await login('admin@gvc.school');
    for (const t of ['store_items', 'purchase_orders', 'purchase_requests', 'assets', 'maintenance_tickets']) await owner.sql`delete from ${owner.sql(t)}`;
  });
  afterAll(closeApp);

  it('is for store staff only', async () => {
    expect((await call(teacher, 'GET', '/api/store/items')).status).toBe(403);
    expect((await call(other, 'GET', '/api/store/items')).body.items).toEqual([]);
  });

  it('issues stock together, keeps hazards to labs and warns about low stock', async () => {
    tubes = (await call(admin, 'POST', '/api/store/items', { name: 'Test tubes', stock: 340, reorderLevel: 50 })).body;
    paper = (await call(admin, 'POST', '/api/store/items', { name: 'Litmus paper', unit: 'packs', stock: 22, reorderLevel: 20 })).body;
    acid = (await call(admin, 'POST', '/api/store/items', { name: 'Hydrochloric acid', unit: 'bottles', stock: 9, reorderLevel: 3, hazard: true })).body;
    expect((await call(admin, 'POST', '/api/store/items', { name: 'test TUBES' })).status).toBe(409);
    const issue = (department: string, lines: object[]) => call(admin, 'POST', '/api/store/issues', { department, receivedBy: 'Rahul Gupta', lines });
    expect((await issue('Housekeeping', [{ itemId: acid.id, qty: 1 }])).status).toBe(400);
    expect((await issue('Science labs', [{ itemId: tubes.id, qty: 400 }])).status).toBe(400);
    expect((await issue('Science labs', [{ itemId: tubes.id, qty: 2 }, { itemId: tubes.id, qty: 1 }])).status).toBe(400);
    const ok = await issue('Science labs', [{ itemId: tubes.id, qty: 2 }, { itemId: paper.id, qty: 4 }, { itemId: acid.id, qty: 1 }]);
    expect(ok.status).toBe(201);
    expect(ok.body).toEqual({ issued: 3, belowReorder: ['Litmus paper'] });
    const items = (await call(admin, 'GET', '/api/store/items')).body;
    expect(items.items.find((i: any) => i.name === 'Test tubes').stock).toBe(338);
    expect(items.low.map((i: any) => i.name)).toEqual(['Litmus paper']);
  });

  it('routes purchase requests to the right approver', async () => {
    const small = (await call(admin, 'POST', '/api/store/requests', { itemName: 'Litmus paper', qty: 20, estPaise: 76000 })).body;
    const big = (await call(admin, 'POST', '/api/store/requests', { itemName: 'Microscopes', qty: 5, estPaise: 900000 })).body;
    expect(small.approver).toBe('Store in-charge');
    expect(big.approver).toBe('Principal');
    expect((await call(admin, 'POST', `/api/store/requests/${big.id}/decide`, { decision: 'approved' })).body.status).toBe('approved');
    expect((await call(admin, 'POST', `/api/store/requests/${big.id}/decide`, { decision: 'rejected' })).status).toBe(409);
    expect((await call(admin, 'GET', '/api/store/requests')).body[0].status).toBe('pending');
  });

  it('receives goods in parts and pays only for what arrived', async () => {
    po = (await call(admin, 'POST', '/api/store/pos', { number: 'PO-2026-0418', vendor: 'Sharma Stationers', lines: [{ itemName: 'A4 paper', qty: 200, unitPaise: 40000 }, { itemName: 'Chalk', qty: 50, unitPaise: 2000 }] })).body;
    expect((await call(admin, 'POST', '/api/store/pos', { number: 'PO-2026-0418', vendor: 'Sharma Stationers', lines: [{ itemName: 'Chalk', qty: 1 }] })).status).toBe(409);
    const lines = (await call(admin, 'GET', '/api/store/pos')).body[0].lines;
    const paperLine = lines.find((l: any) => l.itemName === 'A4 paper'), chalkLine = lines.find((l: any) => l.itemName === 'Chalk');
    const first = await call(admin, 'POST', `/api/store/pos/${po.id}/grn`, { lines: [{ lineId: paperLine.id, received: 200 }, { lineId: chalkLine.id, received: 0 }] });
    expect(first.body).toMatchObject({ status: 'partial', payablePaise: 200 * 40000, short: [{ itemName: 'Chalk', missing: 50 }] });
    expect((await call(admin, 'POST', `/api/store/pos/${po.id}/grn`, { lines: [{ lineId: chalkLine.id, received: 51 }] })).status).toBe(400);
    const second = await call(admin, 'POST', `/api/store/pos/${po.id}/grn`, { lines: [{ lineId: chalkLine.id, received: 50 }] });
    expect(second.body.status).toBe('closed');
    expect((await call(admin, 'POST', `/api/store/pos/${po.id}/grn`, { lines: [{ lineId: chalkLine.id, received: 1 }] })).status).toBe(409);
  });

  it('finds an asset by tag with its book value, and a ticket puts it under repair', async () => {
    asset = (await call(admin, 'POST', '/api/store/assets', { tag: 'ast-0841', name: 'Ceiling fan', location: 'Room 204', costPaise: 285000, purchasedOn: '2020-01-01', warrantyUntil: '2022-01-01' })).body;
    expect((await call(admin, 'POST', '/api/store/assets', { tag: 'AST-0841', name: 'x1', costPaise: 1, purchasedOn: '2020-01-01' })).status).toBe(409);
    const a = (await call(admin, 'GET', '/api/store/assets/by-tag/AST-0841')).body;
    expect(a).toMatchObject({ name: 'Ceiling fan', warrantyEnded: true });
    expect(a.bookValuePaise).toBeGreaterThan(0); expect(a.bookValuePaise).toBeLessThan(285000);
    expect((await call(admin, 'GET', '/api/store/assets/by-tag/NOPE-1')).status).toBe(404);
    await call(admin, 'POST', `/api/store/assets/${asset.id}/move`, { location: 'Room 205' });
    const t = (await call(admin, 'POST', '/api/store/tickets', { title: 'Fan is noisy', assetId: asset.id })).body;
    expect((await call(admin, 'GET', '/api/store/assets/by-tag/AST-0841')).body).toMatchObject({ status: 'repair', location: 'Room 205' });
    expect((await call(admin, 'POST', `/api/store/tickets/${t.id}/done`)).status).toBe(200);
    expect((await call(admin, 'POST', `/api/store/tickets/${t.id}/done`)).status).toBe(404);
    expect((await call(admin, 'POST', `/api/store/assets/${asset.id}/service`, { note: 'Capacitor replaced', costPaise: 18000 })).status).toBe(201);
    const h = (await call(admin, 'GET', '/api/store/assets/by-tag/AST-0841')).body;
    expect(h.status).toBe('in_use'); expect(h.history).toHaveLength(2);
    expect((await call(other, 'GET', '/api/store/assets/by-tag/AST-0841')).status).toBe(404);
  });
});

describe('patrol, hostel, health and exam incidents', () => {
  let admin: string, teacher: string, other: string, parent: string, kids: any[];
  const drain = async () => { const w = worker(await getApp()); while ((await w.tick()) > 0); };
  beforeAll(async () => {
    admin = await login('admin@kvp.school'); teacher = await login('teacher@kvp.school'); other = await login('admin@gvc.school'); parent = await parentLogin();
    kids = (await call(admin, 'GET', '/api/students?pageSize=3')).body.items;
    for (const t of ['patrol_checkpoints', 'hostel_rooms', 'mess_menu', 'hostel_visits', 'hostel_approved_visitors', 'health_camps', 'exam_incidents', 'maintenance_tickets']) await owner.sql`delete from ${owner.sql(t)}`;
  });
  afterAll(async () => { await owner.close(); await closeApp(); });
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  it('tracks a patrol round and turns notes into tickets', async () => {
    const a = (await call(admin, 'POST', '/api/security/patrol/checkpoints', { name: 'Main gate', sort: 1 })).body;
    const b = (await call(admin, 'POST', '/api/security/patrol/checkpoints', { name: 'Back wall', sort: 2 })).body;
    expect((await call(admin, 'POST', '/api/security/patrol/checkpoints', { name: 'main GATE' })).status).toBe(409);
    expect((await call(admin, 'POST', '/api/security/patrol/scan', { checkpointId: a.id })).status).toBe(201);
    expect((await call(admin, 'POST', '/api/security/patrol/scan', { checkpointId: a.id })).status).toBe(409);
    expect((await call(admin, 'GET', '/api/security/patrol')).body).toMatchObject({ done: 1, total: 2 });
    expect((await call(admin, 'GET', '/api/security/patrol?round=2')).body.done).toBe(0);
    await call(admin, 'POST', '/api/security/patrol/notes', { checkpointId: b.id, text: 'Lock loose, photo added' });
    expect((await call(admin, 'GET', '/api/store/tickets')).body[0]).toMatchObject({ source: 'patrol', title: 'Note at Back wall' });
    expect((await call(teacher, 'GET', '/api/security/patrol')).status).toBe(403);
  });

  it('allots beds without overfilling a room and tells the parent', async () => {
    const room = (await call(admin, 'POST', '/api/hostel/rooms', { name: '216', beds: 2 })).body;
    expect((await call(admin, 'POST', '/api/hostel/rooms', { name: '216', beds: 3 })).status).toBe(409);
    const set = (i: number) => call(admin, 'PUT', `/api/hostel/students/${kids[i].id}/room`, { roomId: room.id });
    expect((await set(0)).status).toBe(200); expect((await set(1)).status).toBe(200); expect((await set(2)).status).toBe(409);
    expect((await set(0)).status).toBe(200);
    const r = (await call(admin, 'GET', '/api/hostel/rooms')).body;
    expect(r).toMatchObject({ beds: 2, occupied: 2, free: 0 });
    await drain();
    expect((await call(admin, 'GET', '/api/hostel/rooms')).body.items[0].occupants).toHaveLength(2);
    expect((await call(teacher, 'GET', '/api/hostel/rooms')).status).toBe(403);
    expect((await call(other, 'GET', '/api/hostel/rooms')).body.items).toEqual([]);
  });

  it('counts dinner for the cook', async () => {
    const d = today();
    await call(admin, 'PUT', '/api/hostel/mess/menu', { date: d, meal: 'dinner', items: 'Dal makhani, mix veg, roti, kheer' });
    expect((await call(admin, 'POST', '/api/hostel/mess/skips', { studentId: kids[2].id, date: d })).status).toBe(400);
    await call(admin, 'POST', '/api/hostel/mess/skips', { studentId: kids[0].id, date: d, reason: 'outpass' });
    const m = (await call(admin, 'GET', '/api/hostel/mess')).body;
    expect(m.dinner).toEqual({ residents: 2, skipped: 0, outpass: 1, sick: 0, toCook: 1 });
    expect(m.menu.find((x: any) => x.meal === 'dinner').items).toContain('kheer');
  });

  it('holds a visitor who is not on the approved list until the parent is called', async () => {
    await call(admin, 'POST', '/api/hostel/approved-visitors', { studentId: kids[0].id, name: 'Rakesh Sharma', relation: 'Father' });
    const ok = (await call(admin, 'POST', '/api/hostel/visits', { studentId: kids[0].id, visitorName: ' rakesh  sharma ' })).body;
    expect(ok).toMatchObject({ approved: true, decision: 'allowed' });
    const held = (await call(admin, 'POST', '/api/hostel/visits', { studentId: kids[0].id, visitorName: 'Unknown uncle' })).body;
    expect(held).toMatchObject({ approved: false, decision: 'denied' });
    expect((await call(admin, 'POST', `/api/hostel/visits/${held.id}/out`)).status).toBe(404);
    expect((await call(admin, 'GET', '/api/hostel/visits')).body).toMatchObject({ today: 2, insideNow: 1, flagged: 1 });
    expect((await call(admin, 'POST', `/api/hostel/visits/${held.id}/allow`)).status).toBe(200);
    expect((await call(admin, 'POST', `/api/hostel/visits/${held.id}/out`)).status).toBe(200);
    expect((await call(admin, 'GET', '/api/hostel/visits')).body.insideNow).toBe(1);
  });

  it('works out BMI and flags a referral', async () => {
    const camp = (await call(admin, 'POST', '/api/health/camps', { name: 'Annual check-up VIII-A', campOn: today(), doctor: 'Dr A. Mehrotra' })).body;
    const save = (b: object) => call(admin, 'PUT', `/api/health/camps/${camp.id}/screenings`, { studentId: kids[0].id, heightCm: 151, weightKg: 41.5, ...b });
    expect((await save({})).body).toEqual({ bmi: 18.2, referral: false });
    expect((await save({ visionR: '6/12' })).body.referral).toBe(true);
    expect((await save({ visionR: '6/9' })).body.referral).toBe(false);
    expect((await save({ visionR: 'bad' })).status).toBe(400);
    await call(admin, 'PUT', `/api/health/camps/${camp.id}/screenings`, { studentId: kids[1].id, heightCm: 140, weightKg: 35, dental: 'Cavity' });
    expect((await call(admin, 'GET', '/api/health/camps')).body[0]).toMatchObject({ screened: 2, referrals: 1 });
    expect((await call(teacher, 'GET', '/api/health/camps')).status).toBe(403);
  });

  it('keeps an exam incident from parents until the committee decides', async () => {
    const child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    const inc = (await call(teacher, 'POST', '/api/exams/incidents', { studentId: child.id, examName: 'Science half-yearly', kind: 'chit', statement: 'Chit with formulas under the answer sheet at 10:42.' })).body;
    await drain();
    expect(JSON.stringify((await call(parent, 'GET', '/api/notifications')).body)).not.toContain('exam committee');
    expect((await call(teacher, 'GET', '/api/exams/incidents')).status).toBe(403);
    expect((await call(teacher, 'POST', `/api/exams/incidents/${inc.id}/decide`, { decision: 'Warning' })).status).toBe(403);
    expect((await call(admin, 'POST', `/api/exams/incidents/${inc.id}/decide`, { decision: 'Written warning, no mark deduction' })).body.status).toBe('decided');
    expect((await call(admin, 'POST', `/api/exams/incidents/${inc.id}/decide`, { decision: 'Again' })).status).toBe(409);
    await drain();
    expect(JSON.stringify((await call(parent, 'GET', '/api/notifications')).body)).toContain('exam committee');
  });
});

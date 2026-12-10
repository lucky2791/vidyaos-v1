import { afterAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, parentLogin, worker } from './helpers.js';

afterAll(closeApp);

describe('settings', () => {
  it('lists every registry setting with defaults', async () => {
    const a = await login('admin@kvp.school');
    const r = await call(a, 'GET', '/api/settings');
    expect(r.body.find((s: any) => s.key === 'fees.grace_days').default).toBe(5);
  });

  it('rejects invalid and unknown values with field errors', async () => {
    const a = await login('admin@kvp.school');
    const r = await call(a, 'PUT', '/api/settings', { values: { 'fees.grace_days': -1, 'nope.key': 1 } });
    expect(r.status).toBe(400);
    expect(Object.keys(r.body.error.details.fields).sort()).toEqual(['fees.grace_days', 'nope.key']);
  });

  it('settings change behaviour: turning online payments off blocks checkout; reset restores', async () => {
    const a = await login('admin@kvp.school');
    expect((await call(a, 'PUT', '/api/settings', { values: { 'payments.online_enabled': false } })).status).toBe(200);
    const p = await parentLogin();
    const kid = (await call(p, 'GET', '/api/parent/home')).body.children[0];
    const inv = (await call(p, 'GET', `/api/parent/children/${kid.id}/invoices`)).body[0];
    const blocked = await call(p, 'POST', '/api/payments/orders', { invoiceId: inv.id });
    expect(blocked.body.error.code).toBe('ONLINE_PAYMENTS_OFF');
    await call(a, 'DELETE', '/api/settings/payments.online_enabled');
    const list = (await call(a, 'GET', '/api/settings')).body;
    expect(list.find((s: any) => s.key === 'payments.online_enabled').isDefault).toBe(true);
  });

  it('brand colour is returned to the apps via /auth/me', async () => {
    const a = await login('admin@kvp.school');
    await call(a, 'PUT', '/api/settings', { values: { 'branding.primary_color': '#0E9F6E' } });
    expect((await call(a, 'GET', '/api/auth/me')).body.settings['branding.primary_color']).toBe('#0E9F6E');
    await call(a, 'PUT', '/api/settings', { values: { 'branding.primary_color': '#2D5BFF' } });
  });
});

describe('circulars & notifications', () => {
  it('class-targeted circular reaches only those parents and records reads', async () => {
    const a = await login('principal@kvp.school');
    const classes = (await call(a, 'GET', '/api/classes')).body;
    const class5 = classes.find((c: any) => c.name === 'Class 5');
    const c = await call(a, 'POST', '/api/circulars', { title: 'Class 5 picnic', body: 'Picnic on Friday.', audience: 'classes', classIds: [class5.id], priority: 'important' });
    expect(c.status).toBe(201);
    const app = await getApp();
    // One tick takes 20 jobs; earlier test files may have left more waiting.
    while (await worker(app).tick()) { /* drain */ }

    const p = await parentLogin(); // Aarav is in Class 5
    const list = (await call(p, 'GET', '/api/circulars')).body.items;
    expect(list.some((x: any) => x.id === c.body.id)).toBe(true);
    const notes = (await call(p, 'GET', '/api/notifications')).body.items;
    expect(notes.some((n: any) => n.title.includes('Class 5 picnic'))).toBe(true);
    await call(p, 'GET', `/api/circulars/${c.body.id}`);
    const stats = (await call(a, 'GET', `/api/circulars/${c.body.id}`)).body.stats;
    expect(stats.reads).toBeGreaterThanOrEqual(2); // author + parent
    expect(stats.audience).toBeGreaterThan(20);

    const [{ schoolId }] = await app.deps.db.system((tx) => tx`select school_id from classes where id = ${class5.id}`);
    const [other] = await app.deps.db.system((tx) => tx`
      select u.phone from users u join guardians g on g.user_id = u.id join students st on st.id = g.student_id join classes cl on cl.id = st.class_id
      where cl.name = 'Class 1' and u.phone <> '+919876500001' and cl.school_id = ${schoolId} limit 1`);
    const op = await login(other.phone.replace('+91', ''));
    const otherList = (await call(op, 'GET', '/api/circulars')).body.items;
    expect(otherList.some((x: any) => x.id === c.body.id)).toBe(false);
  });

  it('notifications can be marked read', async () => {
    const p = await parentLogin();
    const before = (await call(p, 'GET', '/api/notifications')).body.unread;
    expect(before).toBeGreaterThan(0);
    await call(p, 'POST', '/api/notifications/read-all');
    expect((await call(p, 'GET', '/api/notifications')).body.unread).toBe(0);
  });
});

describe('dashboards & reports', () => {
  it('admin dashboard has attendance, students and fees; teacher has no fees', async () => {
    const a = await call(await login('admin@kvp.school'), 'GET', '/api/dashboard');
    expect(a.body.attendance.sectionsTotal).toBe(23);
    expect(a.body.fees.monthly).toHaveLength(6);
    const t = await call(await login('teacher@kvp.school'), 'GET', '/api/dashboard');
    expect(t.body.fees).toBeUndefined();
    expect(t.body.attendance.sections).toHaveLength(1);
  });

  it('reports return JSON and CSV', async () => {
    const a = await login('admin@kvp.school');
    const att = (await call(a, 'GET', '/api/reports/attendance')).body;
    expect(att.items.length).toBeGreaterThan(400);
    expect(att.summary.markedStudents).toBe(att.items.filter((i: any) => i.days > 0).length);
    expect(att.summary.markedDays).toBeGreaterThanOrEqual(Math.max(...att.items.map((i: any) => i.days)));
    expect((await call(a, 'GET', '/api/reports/collection')).body.total.count).toBeGreaterThan(0);
    const d = await call(a, 'GET', '/api/reports/defaulters?format=csv');
    expect(d.headers['content-type']).toMatch(/text\/csv/);
    const all = await call(a, 'GET', '/api/reports/defaulters?onlyOverdue=false');
    const overdue = await call(a, 'GET', '/api/reports/defaulters?onlyOverdue=true');
    expect(all.body.summary.students).toBeGreaterThanOrEqual(overdue.body.summary.students);
  });

  it('audit log records changes', async () => {
    const a = await login('admin@kvp.school');
    const r = await call(a, 'GET', '/api/audit?action=settings');
    expect(r.body.items.length).toBeGreaterThan(0);
  });

  it('OpenAPI document is served', async () => {
    const app = await getApp();
    const doc = app.swagger() as any;
    expect(Object.keys(doc.paths).length).toBeGreaterThan(60);
  });
});

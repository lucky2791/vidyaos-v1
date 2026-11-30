import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { queueParentSms, renderParentSms, rupees, sendParentSms } from '../src/jobs/parentsms.js';
import type { Runtime } from '../src/modules/integrations/integrations.service.js';
import { call, closeApp, config, getApp, login, ownerDb, worker } from './helpers.js';

const owner = ownerDb();
let admin: string;
let kvp: string;
const rc = (keys: Record<string, string>, provider: Runtime['SMS_PROVIDER']) => ({ ...config, SMS_PROVIDER: provider, keys }) as unknown as Runtime;
const queued = () => owner.sql<{ payload: any }[]>`select payload from outbox where kind = 'sms.parent' order by id`;

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  kvp = (await owner.sql<{ id: string }[]>`select id from schools where name like 'Kashi%'`)[0]!.id;
  await owner.sql`delete from outbox where kind = 'sms.parent'`;
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  await owner.sql`delete from settings where school_id = ${kvp} and key like 'notifications.sms_%'`;
  await owner.sql`delete from outbox where kind = 'sms.parent'`;
  await owner.sql`delete from counters where key like 'sms:%'`;
  await owner.close();
  await closeApp();
});

const parentsOf = async () => (await owner.sql<{ studentId: string; userId: string }[]>`
  select g.student_id, g.user_id from guardians g join users u on u.id = g.user_id
  where g.school_id = ${kvp} and u.phone = '+919876500001'
  -- A child with a bill still to pay, whichever order the database gives them in.
  order by exists (select 1 from invoices i where i.student_id = g.student_id and i.status in ('due', 'partial', 'overdue')) desc, g.student_id limit 1`)[0]!;

describe('SMS to parents', () => {
  it('words the message from its template, within DLT limits', () => {
    const vars = { amount: rupees(270050), student: 'A name that is far longer than thirty characters', date: '2026-12-10', school: 'KVP' };
    const m = renderParentSms(rc({ 'sms.fee_due_text': 'Fee {#var#} for {#var#} due {#var#} - {#var#}' }, 'smsfortius'), 'fee_due', vars)!;
    expect(m.text).toBe('Fee Rs.2,700.5 for A name that is far longer than due 2026-12-10 - KVP');
    // A real provider is not sent wording that was never approved.
    expect(renderParentSms(rc({}, 'smsfortius'), 'fee_due', vars)).toBeNull();
    expect(renderParentSms(rc({}, 'fast2sms'), 'fee_due', vars)).toBeNull();
    expect(renderParentSms(rc({}, 'log'), 'fee_due', vars)!.text).toContain('Rs.2,700.5');
  });

  it('is queued only for what the school switched on', async () => {
    const p = await parentsOf();
    const app = await getApp();
    const queue = () => app.deps.db.tenant({ schoolId: kvp, userId: null }, (tx) => queueParentSms(tx, kvp, 'absent', [p.userId], { student: 'Aarav', date: '2026-12-01' }));
    expect(await queue()).toBe(0);
    expect((await call(admin, 'PUT', '/api/settings', { values: { 'notifications.sms_absent': true } })).status).toBe(200);
    expect(await queue()).toBe(1);
    const [job] = await queued();
    expect(job!.payload).toMatchObject({ phone: '+919876500001', kind: 'absent', vars: { student: 'Aarav' } });
    expect(job!.payload.vars.school).toMatch(/^Kashi/);
  });

  it('goes out with the right Fast2SMS template and is counted for the school', async () => {
    const calls: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => { calls.push(JSON.parse(String(init.body))); return Response.json({ return: true }); }));
    const keys = { 'sms.fast2sms_key': 'k', 'sms.fast2sms_sender': 'ESOFTX', 'sms.absent_id': '555', 'sms.fast2sms_template': '1' };
    const app = await getApp();
    await app.deps.db.tenant({ schoolId: kvp, userId: null }, (tx) =>
      sendParentSms(tx, rc(keys, 'fast2sms'), () => {}, kvp, { phone: '+919876500001', kind: 'absent', vars: { student: 'Aarav', date: '2026-12-01', school: 'KVP' } }));
    expect(calls[0]).toMatchObject({ message: 555, variables_values: 'Aarav|2026-12-01|KVP', numbers: '9876500001' });
    const billing = (await call(await login('admin@ethersoftex.org'), 'GET', '/api/platform/billing')).body;
    expect(billing.schools.find((s: any) => s.id === kvp).smsSent).toBe(1);
  });

  it('follows a payment, and tells a newly added parent', async () => {
    await call(admin, 'PUT', '/api/settings', { values: { 'notifications.sms_fee_received': true, 'notifications.sms_welcome': true } });
    await owner.sql`delete from outbox where kind = 'sms.parent'`;
    const p = await parentsOf();
    const [inv] = await owner.sql<{ id: string }[]>`select id from invoices where student_id = ${p.studentId} and status in ('due', 'partial', 'overdue') limit 1`;
    expect((await call(admin, 'POST', `/api/fees/invoices/${inv!.id}/payments`, { amountPaise: 100, method: 'cash' })).status).toBe(201);
    const app = await getApp();
    for (let i = 0; i < 10 && (await worker(app).tick()) > 0; i++);
    expect((await queued()).map((q) => q.payload.kind)).toContain('fee_received');

    await owner.sql`delete from outbox where kind = 'sms.parent'`;
    const add = (phone: string) => call(admin, 'POST', `/api/students/${p.studentId}/guardians`, { name: 'Test Guardian', phone, relation: 'Guardian' });
    expect((await add('9000000123')).status).toBe(201);
    expect((await queued()).map((q) => q.payload.kind)).toEqual(['welcome']);
    // Linking the same parent again sends nothing.
    await add('9000000123');
    expect(await queued()).toHaveLength(1);
    await owner.sql`delete from users where phone = '+919000000123' and school_id = ${kvp}`;
  });
});

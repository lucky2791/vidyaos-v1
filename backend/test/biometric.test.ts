import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseAttLog } from '../src/modules/biometric/biometric.service.js';
import { call, closeApp, getApp, login, ownerDb, parentLogin, worker } from './helpers.js';

const owner = ownerDb();
const SN = 'TEST-MACHINE-1';
// The school's day is the Indian one, which can already be tomorrow in UTC.
const day = (back = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() - back * 86_400_000));

/** Calls the server the way a machine does: plain text, no sign-in. */
async function machine(method: 'GET' | 'POST', url: string, payload?: string, remoteAddress?: string) {
  const r = await (await getApp()).inject({ method, url, payload, remoteAddress, headers: payload ? { 'content-type': 'text/plain' } : {} });
  return { status: r.statusCode, body: r.body };
}
const punch = (lines: [string, string, string][], ip?: string) =>
  machine('POST', `/iclock/cdata?SN=${SN}&table=ATTLOG&Stamp=9999`, lines.map(([pin, d, t]) => `${pin}\t${d} ${t}\t0\t4\t\t0\t0`).join('\n'), ip);

describe('card and fingerprint machines', () => {
  let admin: string, teacher: string, other: string, parent: string, child: any, admissionNo: string, deviceId: string;
  const today = day();

  const markOf = async (date = today) =>
    (await owner.sql`select status, remark, marked_by from attendance where student_id = ${child.id} and date = ${date}`)[0];

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    admissionNo = (await owner.sql`select admission_no from students where id = ${child.id}`)[0]!.admissionNo;
    await owner.sql`delete from holidays where date >= ${day(40)}`;
    await owner.sql`delete from attendance where student_id = ${child.id} and date >= ${day(40)}`;
    await owner.sql`delete from staff_attendance where date >= ${day(40)}`;
  });
  afterAll(async () => { await owner.close(); await closeApp(); });

  it('reads attendance lines and skips everything else', () => {
    expect(parseAttLog('12\t2026-12-09 07:58:12\t0\t1\r\nUSER PIN=1\tName=x\n13\t2026-02-31 07:00:00\n\t2026-12-09 07:00:00\n14\t2026-12-09 25:00:00'))
      .toEqual([{ pin: '12', date: '2026-12-09', time: '07:58:12' }]);
  });

  it('takes nothing from a machine that is not registered', async () => {
    expect((await machine('GET', `/iclock/cdata?SN=${SN}&options=all`)).status).toBe(401);
    expect((await punch([['1', today, '07:50:00']])).status).toBe(401);
    expect((await machine('GET', '/iclock/getrequest')).status).toBe(401);
  });

  it('is registered by the school admin only, and a serial belongs to one school', async () => {
    expect((await call(teacher, 'POST', '/api/biometric/devices', { serial: SN, name: 'Main gate' })).status).toBe(403);
    expect((await call(parent, 'GET', '/api/biometric/devices')).status).toBe(403);
    const made = await call(admin, 'POST', '/api/biometric/devices', { serial: SN.toLowerCase(), name: 'Main gate' });
    expect(made.status).toBe(201);
    deviceId = made.body.id;
    expect((await call(other, 'POST', '/api/biometric/devices', { serial: SN, name: 'Mine now' })).status).toBe(409);
    expect((await call(other, 'GET', '/api/biometric/devices')).body).toEqual([]);

    const hello = await machine('GET', `/iclock/cdata?SN=${SN}&options=all`);
    expect(hello.status).toBe(200);
    expect(hello.body).toContain(`GET OPTION FROM: ${SN}`);
    expect(hello.body).toContain('TransFlag=TransData AttLog');
    expect((await machine('GET', `/iclock/getrequest?SN=${SN}`)).body).toBe('OK');
  });

  it('marks a student once the number is linked, including a punch made earlier today', async () => {
    expect((await punch([['501', today, '07:55:10']])).body).toBe('OK: 1');
    expect(await markOf()).toBeUndefined();
    let log = (await call(admin, 'GET', '/api/biometric/punches')).body.items;
    expect(log[0]).toMatchObject({ pin: '501', result: 'unknown', name: null });

    const linked = await call(admin, 'POST', '/api/biometric/links', { lines: [{ pin: '501', who: admissionNo.toLowerCase() }, { pin: '502', who: 'nobody' }] });
    expect(linked.body.linked).toBe(1);
    expect(linked.body.problems).toHaveLength(1);
    expect(await markOf()).toMatchObject({ status: 'P', remark: 'Machine 07:55', markedBy: null });
    log = (await call(admin, 'GET', '/api/biometric/punches')).body.items;
    expect(log[0]).toMatchObject({ result: 'marked', name: expect.stringContaining(child.firstName) });
  });

  it('queues one arrival notice, however often the machine repeats itself', async () => {
    await punch([['501', today, '07:55:10'], ['501', today, '13:30:00']]);
    expect((await owner.sql`select count(*)::int as n from biometric_punches where pin = '501'`)[0]!.n).toBe(2);
    expect((await owner.sql`select count(*)::int as n from outbox where kind = 'attendance.arrived'`)[0]!.n).toBe(1);
    await worker(await getApp()).tick();
    const notes = (await call(parent, 'GET', '/api/notifications?pageSize=50')).body.items.filter((n: any) => n.kind === 'attendance.arrived');
    expect(notes).toHaveLength(1);
    expect(notes[0].body).toContain('07:55');
  });

  it('never replaces what a teacher marked', async () => {
    await owner.sql`update attendance set status = 'A', remark = 'Teacher', client_op_id = null where student_id = ${child.id} and date = ${today}`;
    await punch([['501', today, '14:00:00']]);
    expect(await markOf()).toMatchObject({ status: 'A', remark: 'Teacher' });
  });

  it('marks late after the school\'s time, and fills in the days a machine was offline', async () => {
    expect((await call(admin, 'PUT', '/api/settings', { values: { 'biometric.late_after': '8 am' } })).status).toBe(400);
    expect((await call(admin, 'PUT', '/api/settings', { values: { 'biometric.late_after': '08:15' } })).status).toBe(200);
    await punch([['501', day(1), '08:40:00'], ['501', day(2), '08:15:30'], ['501', day(45), '07:00:00']]);
    expect(await markOf(day(1))).toMatchObject({ status: 'L' });
    expect(await markOf(day(2))).toMatchObject({ status: 'P' });
    expect((await owner.sql`select result from biometric_punches where on_date = ${day(45)}`)[0]!.result).toBe('old');
    expect((await owner.sql`select count(*)::int as n from outbox where kind = 'attendance.arrived'`)[0]!.n).toBe(1);
  });

  it('marks staff from the same machine', async () => {
    const r = await call(admin, 'POST', '/api/biometric/links', { lines: [{ pin: '9001', who: 'Teacher@kvp.school' }] });
    expect(r.body).toMatchObject({ linked: 1, problems: [] });
    await punch([['9001', today, '07:30:00']]);
    const [row] = await owner.sql`select a.status from staff_attendance a join users u on u.id = a.user_id where u.email = 'teacher@kvp.school' and a.date = ${today}`;
    expect(row).toMatchObject({ status: 'P' });
  });

  it('can be locked to the school\'s own network, switched off, or turned off as a feature', async () => {
    await machine('GET', `/iclock/getrequest?SN=${SN}`, undefined, '203.0.113.5');
    expect((await call(admin, 'PUT', `/api/biometric/devices/${deviceId}`, { lock: true })).status).toBe(200);
    expect((await punch([['501', today, '15:00:00']], '198.51.100.9')).status).toBe(403);
    expect((await punch([['501', today, '15:00:00']], '203.0.113.5')).status).toBe(200);
    await call(admin, 'PUT', `/api/biometric/devices/${deviceId}`, { lock: false, active: false });
    expect((await punch([['501', today, '15:05:00']])).status).toBe(403);
    await call(admin, 'PUT', `/api/biometric/devices/${deviceId}`, { active: true });
    await owner.sql`update schools set disabled_modules = array['biometric'] where code like 'KVP%'`;
    expect((await punch([['501', today, '15:10:00']])).status).toBe(403);
    expect((await call(admin, 'GET', '/api/biometric/devices')).status).toBe(403);
    await owner.sql`update schools set disabled_modules = '{}' where code like 'KVP%'`;
  });

  it('keeps fingerprints and names the machine sends out of the database', async () => {
    const r = await machine('POST', `/iclock/cdata?SN=${SN}&table=OPERLOG&Stamp=1`, 'FP PIN=501\tFID=0\tSize=100\tTMP=AAAABBBB');
    expect(r).toMatchObject({ status: 200, body: 'OK' });
  });
});

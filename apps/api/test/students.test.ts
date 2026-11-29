import { afterAll, describe, expect, it } from 'vitest';
import { call, closeApp, login } from './helpers.js';

afterAll(closeApp);

describe('students', () => {
  it('searches by name, admission number and parent phone', async () => {
    const a = await login('admin@kvp.school');
    const byName = await call(a, 'GET', '/api/students?q=Maurya');
    expect(byName.body.items.some((s: any) => s.firstName === 'Aarav')).toBe(true);
    const byPhone = await call(a, 'GET', '/api/students?q=9876500001');
    expect(byPhone.body.items.map((s: any) => s.firstName).sort()).toEqual(['Aarav', 'Ananya']);
    const empty = await call(a, 'GET', '/api/students?classId=&q=');
    expect(empty.status).toBe(200);
  });

  it('admits a student; the guardian can then sign in with their phone', async () => {
    const a = await login('admin@kvp.school');
    const classes = (await call(a, 'GET', '/api/classes')).body;
    const section = classes.find((c: any) => c.name === 'Class 3').sections[0];
    const r = await call(a, 'POST', '/api/students', {
      admissionNo: 'KVP/2026/9001', firstName: 'Ira', lastName: 'Kushwaha', gender: 'F', dob: '2018-05-10', sectionId: section.id, rollNo: 40,
      guardians: [{ name: 'Sunil Kushwaha', phone: '9415000001', relation: 'Father' }],
    });
    expect(r.status).toBe(201);
    expect(r.body.guardians[0].phone).toBe('+919415000001');
    const dup = await call(a, 'POST', '/api/students', { admissionNo: 'KVP/2026/9001', firstName: 'X', gender: 'M', sectionId: section.id });
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toMatch(/admission number/);
    const otp = await call(null, 'POST', '/api/auth/otp/request', { phone: '9415000001' });
    const v = await call(null, 'POST', '/api/auth/otp/verify', { phone: '9415000001', code: otp.body.devCode });
    const me = await call(v.body.accessToken, 'GET', '/api/auth/me');
    expect(me.body.children[0].firstName).toBe('Ira');
  });

  it('updates a student and moves them to another section', async () => {
    const a = await login('admin@kvp.school');
    const s = (await call(a, 'GET', '/api/students?q=KVP/2026/9001')).body.items[0];
    const classes = (await call(a, 'GET', '/api/classes')).body;
    const target = classes.find((c: any) => c.name === 'Class 3').sections[1];
    const r = await call(a, 'PUT', `/api/students/${s.id}`, { admissionNo: s.admissionNo, firstName: 'Ira', lastName: 'Kushwaha', gender: 'F', sectionId: target.id, status: 'active' });
    expect(r.status).toBe(200);
    expect(r.body.sectionName).toBe('B');
  });

  it('CSV import validates every row and imports only clean files', async () => {
    const a = await login('admin@kvp.school');
    const header = 'admission_no,first_name,last_name,gender,dob,class,section,roll_no,guardian_name,guardian_phone,guardian_relation,address';
    const bad = `${header}\nIMP-1,Ravi,Rai,M,2016-01-01,Class 4,A,41,Om Rai,9415000101,Father,Sigra\nIMP-2,,Rai,X,01-01-2016,Class 99,A,,,,,`;
    const dry = await call(a, 'POST', '/api/students/import', { csv: bad });
    expect(dry.body.created).toBe(0);
    expect(dry.body.errors).toHaveLength(1);
    expect(dry.body.errors[0].row).toBe(3);
    const good = `${header}\nIMP-1,Ravi,Rai,M,2016-01-01,Class 4,A,41,Om Rai,9415000101,Father,"12, Sigra"\nIMP-2,Riya,Rai,F,2017-02-02,Class 2,B,42,Om Rai,9415000101,Father,Sigra`;
    const run = await call(a, 'POST', '/api/students/import', { csv: good });
    expect(run.body.created).toBe(2);
    const sibs = await call(a, 'GET', '/api/students?q=9415000101');
    expect(sibs.body.total).toBe(2); // one parent login for both siblings
  });

  it('exports filtered students as CSV', async () => {
    const a = await login('admin@kvp.school');
    const r = await call(a, 'GET', '/api/students/export.csv?q=Maurya');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.raw).toMatch(/admission_no,first_name/);
    expect(r.raw).toMatch(/Aarav/);
  });

  it('guardians can be added and removed', async () => {
    const a = await login('admin@kvp.school');
    const s = (await call(a, 'GET', '/api/students?q=KVP/2026/9001')).body.items[0];
    const added = await call(a, 'POST', `/api/students/${s.id}/guardians`, { name: 'Rekha Kushwaha', phone: '9415000002', relation: 'Mother' });
    expect(added.body.guardians).toHaveLength(2);
    const g = added.body.guardians.find((x: any) => x.relation === 'Mother');
    const removed = await call(a, 'DELETE', `/api/students/${s.id}/guardians/${g.id}`);
    expect(removed.body.guardians).toHaveLength(1);
  });
});

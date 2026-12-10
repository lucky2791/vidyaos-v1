import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { countDays, payFor } from '../src/modules/hr/payroll.domain.js';
import { call, closeApp, getApp, login, parentLogin } from './helpers.js';

const line = (name: string, rupees: number) => ({ name, amountPaise: rupees * 100 });

describe('salary rules', () => {
  const marks = (...s: string[]) => s.map((status, i) => ({ date: `2025-01-${String(i + 1).padStart(2, '0')}`, status }));

  it('does not charge a day inside an approved leave', () => {
    const c = countDays(marks('A', 'A', 'H', 'L', 'P'), [{ fromDate: '2025-01-02', toDate: '2025-01-03' }]);
    expect(c).toEqual({ present: 1, absent: 1, halfDay: 0, late: 1, leave: 2 });
  });

  it('takes a day for every so many late marks, only when the school says so', () => {
    const base = { earnings: [line('Basic', 30000)], deductions: [line('PF', 1000)], claimsPaise: 500_00, adjustmentPaise: 0, counts: { present: 20, absent: 1, halfDay: 1, late: 7, leave: 0 } };
    expect(payFor({ ...base, latesPerDay: 0 })).toEqual({ grossPaise: 3000000, lopDays: 1.5, lopPaise: 150000, netPaise: 2800000 });
    expect(payFor({ ...base, latesPerDay: 3 }).lopDays).toBe(3.5);
    expect(payFor({ ...base, latesPerDay: 0, adjustmentPaise: -90000_00 }).netPaise).toBe(0);
  });
});

describe('salary', () => {
  let admin: string, teacher: string, accountant: string, parent: string, other: string, staffId: string, slipId: string;
  const month = '2025-01';
  const mine = async () => (await call(admin, 'GET', `/api/payroll?month=${month}`)).body.items.find((r: any) => r.userId === staffId);

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    accountant = await login('accounts@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    staffId = (await call(teacher, 'GET', '/api/auth/me')).body.user.id;
    for (const [day, status] of [['06', 'A'], ['07', 'A'], ['08', 'H'], ['09', 'P']]) {
      await call(admin, 'PUT', '/api/hr/attendance', { date: `${month}-${day}`, entries: [{ userId: staffId, status }] });
    }
  });
  afterAll(closeApp);

  it('is worked out from the salary and the month attendance', async () => {
    expect((await mine()).status).toBe('unset');
    expect((await call(admin, 'PUT', `/api/payroll/salaries/${staffId}`, { earnings: [line('Basic', 24000), line('HRA', 6000)], deductions: [line('PF', 1800)], bankAccount: '0012345', bankIfsc: 'SBIN0000001' })).status).toBe(200);
    expect(await mine()).toMatchObject({ status: 'due', grossPaise: 30000_00, lopDays: 2.5, lopPaise: 2500_00, netPaise: 25700_00 });
  });

  it('pays an approved claim once, and keeps a final salary as it was', async () => {
    const claim = (await call(teacher, 'POST', '/api/hr/claims', { kind: 'travel', purpose: 'Exam duty travel', amountPaise: 300_00 })).body;
    expect((await call(admin, 'POST', `/api/hr/claims/${claim.id}/decide`, { decision: 'approved' })).status).toBe(200);
    expect((await mine()).netPaise).toBe(26000_00);
    expect((await call(admin, 'POST', '/api/payroll/finalise', { month, userId: staffId, adjustmentPaise: 100_00, note: 'Festival' })).body).toEqual({ finalised: 1 });
    expect((await call(admin, 'POST', '/api/payroll/finalise', { month, userId: staffId })).status).toBe(409);
    const row = await mine();
    expect(row).toMatchObject({ status: 'final', netPaise: 26100_00 });
    slipId = row.payslipId;
    // A later change of salary does not touch it, and the claim is not offered again.
    await call(admin, 'PUT', `/api/payroll/salaries/${staffId}`, { earnings: [line('Basic', 40000)], bankAccount: '0012345' });
    expect((await mine()).netPaise).toBe(26100_00);
    const next = (await call(admin, 'GET', '/api/payroll?month=2025-02')).body.items.find((r: any) => r.userId === staffId);
    expect(next.claims).toEqual([]);
  });

  it('shows each person their own slip and keeps others out', async () => {
    const raw = async (token: string, url: string) => (await getApp()).inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
    expect((await call(teacher, 'GET', '/api/payroll/me')).body.map((s: any) => s.id)).toContain(slipId);
    const pdf = await raw(teacher, `/api/payroll/payslips/${slipId}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    expect((await raw(accountant, `/api/payroll/payslips/${slipId}/pdf`)).statusCode).toBe(404);
    expect((await raw(other, `/api/payroll/payslips/${slipId}/pdf`)).statusCode).toBe(404);
    expect((await call(teacher, 'GET', '/api/payroll')).status).toBe(403);
    expect((await call(parent, 'GET', '/api/payroll/me')).status).toBe(403);
    expect((await call(other, 'PUT', `/api/payroll/salaries/${staffId}`, { earnings: [line('Basic', 1)] })).status).toBe(404);
    expect((await raw(admin, `/api/payroll/bank.csv?month=${month}`)).body).toContain('0012345');
  });

  it('can be reopened, which frees the claim', async () => {
    expect((await call(admin, 'DELETE', `/api/payroll/payslips/${slipId}`)).status).toBe(200);
    expect((await mine()).claims.length).toBe(1);
  });
});

/** Staff salary: set it, see the month worked out from attendance, finalise, and hand out payslips. */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, asc, between, desc, eq, gte, inArray, isNull, ne, sql } from 'drizzle-orm';
import { authOf, can, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { buildPdf, colourOf, factBox, letterhead, line, money, MUTED, signatures, table } from '../../core/pdfdesign.js';
import { audit, toCsv, todayIn } from '../../core/util.js';
import { expenseClaims, payrollRules, payslips, roles, staffAttendance, staffLeaves, staffSalaries, users } from '../../db/schema.js';
import { schoolHead, withLogo } from '../schools/branding.js';
import { getSettings } from '../settings/settings.service.js';
import { countDays, payFor, total, type Counts, type Line } from './payroll.domain.js';

const id = z.object({ id: z.string().uuid() });
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month like 2026-04.');
const paise = z.number().int().min(0).max(1_000_000_000);
const lines = z.array(z.object({ name: z.string().trim().min(1).max(30), amountPaise: paise })).max(10);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

const thisMonth = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']).slice(0, 7);
const latesRule = async (tx: Tx) => (await orm(tx).select({ n: payrollRules.latesPerDay }).from(payrollRules))[0]?.n ?? 0;

interface Item {
  userId: string; name: string; designation: string;
  salary: { earnings: Line[]; deductions: Line[]; bankAccount: string; bankIfsc: string } | null;
  status: 'unset' | 'due' | 'final'; payslipId: string | null;
  earnings: Line[]; deductions: Line[]; claims: { id: string; purpose: string; amountPaise: number }[]; counts: Counts;
  grossPaise: number; lopDays: number; lopPaise: number; adjustmentPaise: number; note: string; netPaise: number;
}

/** Every staff member with the month's pay: the stored payslip, or else worked out now. */
async function monthOf(tx: Tx, m: string, onlyUser?: string) {
  const q = orm(tx);
  const first = `${m}-01`;
  const last = `${m}-${new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate()}`;
  const staff = await q.select({ id: users.id, name: users.name, designation: users.designation, status: users.status }).from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(ne(roles.key, 'parent'), onlyUser ? eq(users.id, onlyUser) : undefined)).orderBy(asc(users.name));
  const latesPerDay = await latesRule(tx);
  const salaries = await q.select().from(staffSalaries);
  const slips = await q.select().from(payslips).where(eq(payslips.month, m));
  const marks = await q.select({ userId: staffAttendance.userId, date: staffAttendance.date, status: staffAttendance.status }).from(staffAttendance)
    .where(between(staffAttendance.date, first, last));
  const leaves = await q.select({ userId: staffLeaves.userId, fromDate: staffLeaves.fromDate, toDate: staffLeaves.toDate }).from(staffLeaves)
    .where(and(eq(staffLeaves.status, 'approved'), sql`${staffLeaves.fromDate} <= ${last}`, gte(staffLeaves.toDate, first)));
  // Approved after the salary was set up and not yet paid: older claims were settled outside.
  const claims = await q.select({ id: expenseClaims.id, userId: expenseClaims.userId, purpose: expenseClaims.purpose, amountPaise: expenseClaims.amountPaise })
    .from(expenseClaims).innerJoin(staffSalaries, eq(staffSalaries.userId, expenseClaims.userId))
    .where(and(eq(expenseClaims.status, 'approved'), isNull(expenseClaims.payslipId), gte(expenseClaims.decidedAt, staffSalaries.createdAt)))
    .orderBy(asc(expenseClaims.claimDate));

  const items = staff.flatMap((u): Item[] => {
    const salary = salaries.find((s) => s.userId === u.id);
    const slip = slips.find((s) => s.userId === u.id);
    // Someone who has left appears only for the months they were paid.
    if (!slip && u.status !== 'active') return [];
    const base = {
      userId: u.id, name: u.name, designation: u.designation ?? '',
      salary: salary ? { earnings: salary.earnings as Line[], deductions: salary.deductions as Line[], bankAccount: salary.bankAccount ?? '', bankIfsc: salary.bankIfsc ?? '' } : null,
    };
    if (slip) {
      return [{
        ...base, status: 'final' as const, payslipId: slip.id, earnings: slip.earnings as Line[], deductions: slip.deductions as Line[],
        claims: slip.claims as { id: string; purpose: string; amountPaise: number }[], counts: slip.counts as Counts,
        grossPaise: slip.grossPaise, lopDays: Number(slip.lopDays), lopPaise: slip.lopPaise, adjustmentPaise: slip.adjustmentPaise, note: slip.note, netPaise: slip.netPaise,
      }];
    }
    const counts = countDays(marks.filter((x) => x.userId === u.id), leaves.filter((x) => x.userId === u.id));
    const own = claims.filter((c) => c.userId === u.id).map((c) => ({ id: c.id, purpose: c.purpose, amountPaise: c.amountPaise }));
    const earnings = (salary?.earnings ?? []) as Line[];
    const deductions = (salary?.deductions ?? []) as Line[];
    const pay = payFor({ earnings, deductions, claimsPaise: total(own.map((c) => ({ name: '', amountPaise: c.amountPaise }))), adjustmentPaise: 0, counts, latesPerDay });
    return [{ ...base, status: salary ? ('due' as const) : ('unset' as const), payslipId: null, earnings, deductions, claims: own, counts, ...pay, adjustmentPaise: 0, note: '' }];
  });
  return { month: m, latesPerDay, items };
}

function drawSlip(doc: PDFKit.PDFDocument, head: Awaited<ReturnType<typeof schoolHead>>, r: Item, m: string) {
  const M = 40;
  const W = doc.page.width - M * 2;
  const brand = colourOf(head.brand);
  let y = letterhead(doc, { ...head, brand }, 'SALARY SLIP', monthName(m), M);
  const c = r.counts;
  y = factBox(doc, [
    ['Name', r.name], ['Designation', r.designation || '-'],
    ['Present', String(c.present + c.late)], ['Absent', String(c.absent)],
    ['Half days', String(c.halfDay)], ['Approved leave', String(c.leave)],
    ['Late', String(c.late)], ['Days without pay', String(r.lopDays)],
  ], M, y, W, brand, 2) + 14;
  const rupees = (p: number) => `Rs ${money(p)}`;
  const columns = [{ label: 'Particulars', width: 70 }, { label: 'Amount', width: 30, align: 'right' as const }];
  y = table(doc, [{ ...columns[0]!, label: 'Earnings' }, columns[1]!], [
    ...r.earnings.map((l) => [l.name, rupees(l.amountPaise)]),
    ...r.claims.map((l) => [`Claim: ${l.purpose}`, rupees(l.amountPaise)]),
    ...(r.adjustmentPaise > 0 ? [[r.note || 'Extra', rupees(r.adjustmentPaise)]] : []),
  ], M, y, W, { brand }) + 12;
  y = table(doc, [{ ...columns[0]!, label: 'Deductions' }, columns[1]!], [
    ...(r.lopDays ? [[`Absence (${r.lopDays} of 30 days)`, rupees(r.lopPaise)]] : []),
    ...r.deductions.map((l) => [l.name, rupees(l.amountPaise)]),
    ...(r.adjustmentPaise < 0 ? [[r.note || 'Other', rupees(-r.adjustmentPaise)]] : []),
  ], M, y, W, { brand }) + 12;
  y = table(doc, columns.map((x, i) => ({ ...x, label: i ? rupees(r.netPaise) : 'NET PAY' })), [], M, y, W, { brand, rowHeight: 26, size: 12 }) + 8;
  if (r.note && r.adjustmentPaise === 0) line(doc, r.note, M, y, W, { size: 9, color: MUTED });
  signatures(doc, ['Employee', 'Accounts', 'Principal'], M, doc.page.height - 90);
}

export const payrollRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  // Salaries are the staff's own business; parents have none.
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Salary'];
  const manage = requirePerm('hr.manage');

  app.get('/payroll', { preHandler: manage, schema: { tags, summary: 'Salary of all staff for a month', querystring: z.object({ month: month.optional() }) } },
    async (req) => withTenant(req, async (tx) => monthOf(tx, req.query.month ?? (await thisMonth(tx, schoolOf(req))))));

  app.put('/payroll/rules', { preHandler: manage, schema: { tags, summary: 'How many late marks cost a day (0 = none)', body: z.object({ latesPerDay: z.number().int().min(0).max(10) }) } },
    async (req) => withTenant(req, async (tx) => {
      await orm(tx).insert(payrollRules).values({ schoolId: schoolOf(req), latesPerDay: req.body.latesPerDay })
        .onConflictDoUpdate({ target: payrollRules.schoolId, set: { latesPerDay: req.body.latesPerDay } });
      return req.body;
    }));

  app.put('/payroll/salaries/:id', {
    preHandler: manage,
    schema: {
      tags, summary: "Set one person's monthly salary", params: id,
      body: z.object({ earnings: lines.min(1), deductions: lines.default([]), bankAccount: z.string().trim().max(30).default(''), bankIfsc: z.string().trim().max(15).default('') }),
    },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const [staff] = await orm(tx).select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
      .where(and(eq(users.id, req.params.id), ne(roles.key, 'parent')));
    if (!staff) throw notFound('Staff member');
    const { earnings, deductions, bankAccount, bankIfsc } = req.body;
    const values = { earnings, deductions, bankAccount: bankAccount || null, bankIfsc: bankIfsc || null };
    await orm(tx).insert(staffSalaries).values({ schoolId, userId: staff.id, ...values })
      .onConflictDoUpdate({ target: staffSalaries.userId, set: { ...values, updatedAt: sql`now()` } });
    await audit(tx, req, { schoolId, userId: a.userId, action: 'salary.set', entity: 'user', entityId: staff.id, meta: { grossPaise: total(earnings) } });
    return { ok: true };
  }));

  app.post('/payroll/finalise', {
    preHandler: manage,
    schema: {
      tags, summary: 'Fix the pay of one person, or of everyone still due',
      body: z.object({ month, userId: z.string().uuid().optional(), adjustmentPaise: z.number().int().min(-1_000_000_000).max(1_000_000_000).default(0), note: z.string().trim().max(120).default('') }),
    },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    if (b.month > (await thisMonth(tx, schoolId))) throw badRequest('This month has not started yet.');
    if (!b.userId && (b.adjustmentPaise || b.note)) throw badRequest('An extra amount or note is for one person at a time.');
    const { items } = await monthOf(tx, b.month, b.userId);
    const due = items.filter((r) => r.status === 'due');
    if (!due.length) throw conflict(items.some((r) => r.status === 'final') ? 'This salary is already final.' : 'Set the salary first.');
    for (const r of due) {
      const q = orm(tx);
      const net = Math.max(0, r.netPaise + b.adjustmentPaise);
      const [slip] = await q.insert(payslips).values({
        schoolId, userId: r.userId, month: b.month, earnings: r.earnings, deductions: r.deductions, claims: r.claims, counts: r.counts,
        grossPaise: r.grossPaise, lopDays: r.lopDays, lopPaise: r.lopPaise, adjustmentPaise: b.adjustmentPaise, note: b.note, netPaise: net, finalisedBy: a.userId,
      }).returning({ id: payslips.id });
      if (r.claims.length) await q.update(expenseClaims).set({ payslipId: slip!.id }).where(inArray(expenseClaims.id, r.claims.map((c) => c.id)));
      await audit(tx, req, { schoolId, userId: a.userId, action: 'salary.finalised', entity: 'payslip', entityId: slip!.id, meta: { month: b.month, netPaise: net } });
    }
    return { finalised: due.length };
  }));

  app.delete('/payroll/payslips/:id', { preHandler: manage, schema: { tags, summary: 'Take back a final salary so it can be redone', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      // Its claims become unpaid again through the foreign key.
      const [gone] = await orm(tx).delete(payslips).where(eq(payslips.id, req.params.id)).returning({ id: payslips.id, month: payslips.month });
      if (!gone) throw notFound('Payslip');
      await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: 'salary.reopened', entity: 'payslip', entityId: gone.id, meta: { month: gone.month } });
      return { ok: true };
    }));

  app.get('/payroll/me', { schema: { tags, summary: 'My payslips' } },
    async (req) => withTenant(req, async (tx) => orm(tx).select({
      id: payslips.id, month: payslips.month, grossPaise: payslips.grossPaise, lopPaise: payslips.lopPaise, netPaise: payslips.netPaise,
    }).from(payslips).where(eq(payslips.userId, authOf(req).userId)).orderBy(desc(payslips.month)).limit(36)));

  app.get('/payroll/payslips/:id/pdf', { schema: { tags, summary: 'Payslip PDF (your own, or HR)', params: id } }, async (req, reply) => {
    const a = authOf(req);
    const { head, row, m } = await withTenant(req, async (tx) => {
      const [slip] = await orm(tx).select({ userId: payslips.userId, month: payslips.month }).from(payslips).where(eq(payslips.id, req.params.id));
      // Someone else's slip looks the same as one that does not exist.
      if (!slip || (slip.userId !== a.userId && !can(a, 'hr.manage'))) throw notFound('Payslip');
      const { items } = await monthOf(tx, slip.month, slip.userId);
      return { head: await schoolHead(tx, schoolOf(req)), row: items[0]!, m: slip.month };
    });
    await withLogo(app.deps.db, app.deps.config, head);
    const pdf = await buildPdf({ size: 'A4', margin: 40, info: { Title: `Salary slip · ${monthName(m)}`, Author: head.name } }, (doc) => drawSlip(doc, head, row, m), { note: 'Powered by VidyaOS', margin: 40 });
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `inline; filename="salary-${m}.pdf"`).send(pdf);
  });

  app.get('/payroll/bank.csv', { preHandler: manage, schema: { tags, summary: 'Final salaries of a month, for the bank', querystring: z.object({ month }) } }, async (req, reply) => {
    const { items } = await withTenant(req, (tx) => monthOf(tx, req.query.month));
    const rows = items.filter((r) => r.status === 'final').map((r) => ({ name: r.name, account: r.salary?.bankAccount ?? '', ifsc: r.salary?.bankIfsc ?? '', amount: r.netPaise / 100 }));
    return reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="salary-${req.query.month}.csv"`)
      .send(toCsv(rows, [{ key: 'name', label: 'name' }, { key: 'account', label: 'account_no' }, { key: 'ifsc', label: 'ifsc' }, { key: 'amount', label: 'amount_inr' }]));
  });
};

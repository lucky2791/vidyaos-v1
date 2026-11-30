import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, forbidden, notFound } from '../../core/errors.js';
import { needsApproval } from '../accounts/controls.js';
import { assertOwned } from '../../core/ownership.js';
import { feeHeads, guardians, invoices, payments, studentConcessions, studentFees, students, users } from '../../db/schema.js';
import { audit, isoDate, parseCsv, todayIn } from '../../core/util.js';
import { buildPdf, colourOf, dateTimeText, factBox, letterhead, line, money, MUTED, signatures, table } from '../../core/pdfdesign.js';
import { getSettings } from '../settings/settings.service.js';
import { withLogo } from '../schools/branding.js';
import { chargeStudent, recordPayment } from './fees.service.js';
import { balanceOf, rupeesInWords } from './fees.domain.js';
import { loadReceipt, METHOD_NAME } from './receipt.js';
import { and, asc, desc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { orm } from '../../core/orm.js';

const id = z.object({ id: z.string().uuid() });
const MAX = 10_000_000;

async function studentOf(tx: Tx, studentId: string) {
  const [s] = await orm(tx).select({ id: students.id, firstName: students.firstName }).from(students).where(eq(students.id, studentId));
  if (!s) throw notFound('Student');
  return s;
}

/** The student and every brother or sister: students sharing a parent. */
const family = (tx: Tx, studentId: string) => {
  const q = orm(tx);
  const theirs = alias(guardians, 'theirs');
  const mine = alias(guardians, 'mine');
  const siblings = q.select({ id: theirs.studentId }).from(mine).innerJoin(theirs, eq(theirs.userId, mine.userId)).where(eq(mine.studentId, studentId));
  return q.select({ id: students.id, name: sql<string>`trim(${students.firstName} || ' ' || ${students.lastName})` }).from(students)
    .where(or(eq(students.id, studentId), inArray(students.id, siblings)))
    .orderBy(desc(sql`${students.id} = ${studentId}`), asc(students.firstName));
};

export const studentFeesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Fees'];
  const read = requirePerm('fees.read');
  const write = requirePerm('fees.write');

  const log = (tx: Tx, req: any, action: string, entityId: string, meta: Record<string, unknown>) =>
    audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action, entity: 'student', entityId, meta });

  app.get('/fees/students/:id', { preHandler: read, schema: { tags, summary: 'A student\'s own fees, standing concessions and the family\'s unpaid bills', params: id } },
    async (req) => withTenant(req, async (tx) => {
      await studentOf(tx, req.params.id);
      const q = orm(tx);
      const extras = await q.select({ feeHeadId: studentFees.feeHeadId, name: feeHeads.name, frequency: feeHeads.frequency, amountPaise: studentFees.amountPaise })
        .from(studentFees).innerJoin(feeHeads, eq(feeHeads.id, studentFees.feeHeadId))
        .where(eq(studentFees.studentId, req.params.id)).orderBy(asc(feeHeads.name));
      const concessions = await q.select({
        id: studentConcessions.id, feeHeadId: studentConcessions.feeHeadId, headName: feeHeads.name, kind: studentConcessions.kind,
        value: studentConcessions.value, reason: studentConcessions.reason, by: users.name,
      }).from(studentConcessions)
        .leftJoin(feeHeads, eq(feeHeads.id, studentConcessions.feeHeadId))
        .leftJoin(users, eq(users.id, studentConcessions.createdBy))
        .where(eq(studentConcessions.studentId, req.params.id)).orderBy(asc(studentConcessions.createdAt));
      const members = await family(tx, req.params.id);
      const open = await q.select({
        id: invoices.id, number: invoices.number, periodLabel: invoices.periodLabel, dueDate: invoices.dueDate, status: invoices.status, studentId: invoices.studentId,
        balancePaise: sql<number>`${invoices.subtotalPaise} + ${invoices.lateFeePaise} - ${invoices.discountPaise} - ${invoices.paidPaise}`.mapWith(Number),
      }).from(invoices)
        .where(and(inArray(invoices.studentId, members.map((m) => m.id)), inArray(invoices.status, ['due', 'partial', 'overdue'])))
        .orderBy(asc(invoices.dueDate), asc(invoices.number));
      const heads = await q.select({ id: feeHeads.id, name: feeHeads.name, frequency: feeHeads.frequency }).from(feeHeads)
        .where(eq(feeHeads.isActive, true)).orderBy(asc(feeHeads.name));
      return { extras, concessions, heads, family: members, open };
    }));

  app.put('/fees/students/:id/extras', {
    preHandler: write,
    schema: { tags, summary: 'Set a fee charged to this student only (0 removes it)', params: id, body: z.object({ feeHeadId: z.string().uuid(), amountPaise: z.number().int().min(0).max(MAX) }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const { feeHeadId, amountPaise } = req.body;
    return withTenant(req, async (tx) => {
      await studentOf(tx, req.params.id);
      await assertOwned(tx, feeHeads, [feeHeadId], 'Fee head');
      const q = orm(tx);
      if (!amountPaise) await q.delete(studentFees).where(and(eq(studentFees.studentId, req.params.id), eq(studentFees.feeHeadId, feeHeadId)));
      else await q.insert(studentFees).values({ schoolId, studentId: req.params.id, feeHeadId, amountPaise })
        .onConflictDoUpdate({ target: [studentFees.studentId, studentFees.feeHeadId], set: { amountPaise } });
      await log(tx, req, 'student_fee.saved', req.params.id, req.body);
      return { ok: true };
    });
  });

  app.post('/fees/students/:id/concessions', {
    preHandler: write,
    schema: {
      tags, summary: 'Give a concession on every new bill of this student', params: id,
      body: z.object({ feeHeadId: z.string().uuid().nullable().default(null), kind: z.enum(['percent', 'flat']), value: z.number().int().min(1).max(MAX), reason: z.string().trim().min(3).max(100) }),
    },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    if (b.kind === 'percent' && b.value > 100) throw badRequest('A percentage cannot be more than 100.');
    const row = await withTenant(req, async (tx) => {
      if (await needsApproval(tx, req, 'discount')) throw forbidden('In your school only an administrator can give a standing concession.');
      await studentOf(tx, req.params.id);
      if (b.feeHeadId) await assertOwned(tx, feeHeads, [b.feeHeadId], 'Fee head');
      const q = orm(tx);
      await q.delete(studentConcessions).where(and(eq(studentConcessions.studentId, req.params.id), sql`${studentConcessions.feeHeadId} is not distinct from ${b.feeHeadId}`));
      const [c] = await q.insert(studentConcessions)
        .values({ schoolId, studentId: req.params.id, feeHeadId: b.feeHeadId, kind: b.kind, value: b.value, reason: b.reason, createdBy: authOf(req).userId })
        .returning({ id: studentConcessions.id });
      await log(tx, req, 'concession.added', req.params.id, b);
      return c!;
    });
    return reply.status(201).send(row);
  });

  app.delete('/fees/students/:id/concessions/:concessionId', {
    preHandler: write,
    schema: { tags, summary: 'Stop a standing concession (bills already made keep it)', params: z.object({ id: z.string().uuid(), concessionId: z.string().uuid() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const [gone] = await orm(tx).delete(studentConcessions)
      .where(and(eq(studentConcessions.id, req.params.concessionId), eq(studentConcessions.studentId, req.params.id))).returning({ id: studentConcessions.id });
    if (!gone) throw notFound('Concession');
    await log(tx, req, 'concession.removed', req.params.id, { concessionId: req.params.concessionId });
    return { ok: true };
  }));

  app.post('/fees/students/:id/charges', {
    preHandler: write,
    schema: {
      tags, summary: 'Bill one student: admission fee, fine, books, or dues from before', params: id,
      body: z.object({ description: z.string().trim().min(3).max(40), amountPaise: z.number().int().min(100).max(1_000_000_000), dueDate: isoDate }),
    },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      await studentOf(tx, req.params.id);
      const s = await getSettings(tx, schoolId, ['school.timezone']);
      const today = todayIn(s['school.timezone']);
      const made = await chargeStudent(tx, schoolId, { studentId: req.params.id, periodLabel: b.description, description: b.description, amountPaise: b.amountPaise, issueDate: today < b.dueDate ? today : b.dueDate, dueDate: b.dueDate });
      await log(tx, req, 'invoice.charged', req.params.id, { ...b, number: made.number });
      return made;
    });
    return reply.status(201).send(row);
  });

  app.post('/fees/old-dues/import', {
    preHandler: write,
    schema: {
      tags, summary: 'Bring in unpaid fees from earlier records: CSV with admission_no,amount. Saved only when every row is right.',
      body: z.object({ csv: z.string().min(10).max(2_000_000), dueDate: isoDate, dryRun: z.boolean().default(false) }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const rows = parseCsv(req.body.csv);
    return withTenant(req, async (tx) => {
      const s = await getSettings(tx, schoolId, ['school.timezone']);
      const today = todayIn(s['school.timezone']);
      const issueDate = today < req.body.dueDate ? today : req.body.dueDate;
      const q = orm(tx);
      const known = new Map((await q.select({ id: students.id, admissionNo: students.admissionNo }).from(students)).map((r) => [r.admissionNo.toLowerCase(), r.id]));
      const billed = new Set((await q.select({ studentId: invoices.studentId }).from(invoices)
        .where(and(eq(invoices.periodLabel, 'Previous dues'), ne(invoices.status, 'cancelled')))).map((r) => r.studentId));
      const errors: { row: number; message: string }[] = [];
      const valid: { studentId: string; amountPaise: number }[] = [];
      rows.forEach((r, i) => {
        const studentId = known.get((r.admission_no ?? '').toLowerCase());
        const amount = Math.round(Number((r.amount ?? '').replace(/,/g, '')) * 100);
        const problem = !studentId ? `admission_no "${r.admission_no}" not found`
          : billed.has(studentId) ? `${r.admission_no} already has previous dues`
            : !Number.isFinite(amount) || amount < 100 || amount > 1_000_000_000 ? `amount "${r.amount}" is not valid` : null;
        if (problem) { errors.push({ row: i + 2, message: problem }); return; }
        billed.add(studentId!);
        valid.push({ studentId: studentId!, amountPaise: amount });
      });
      const totalPaise = valid.reduce((t, v) => t + v.amountPaise, 0);
      if (req.body.dryRun || errors.length) return { total: rows.length, valid: valid.length, created: 0, totalPaise, errors };
      for (const v of valid) await chargeStudent(tx, schoolId, { ...v, periodLabel: 'Previous dues', description: 'Previous dues', issueDate, dueDate: req.body.dueDate });
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'invoices.old_dues_imported', entity: 'invoice', meta: { count: valid.length, totalPaise } });
      return { total: rows.length, valid: valid.length, created: valid.length, totalPaise, errors };
    });
  });

  app.post('/fees/collect', {
    preHandler: requirePerm('fees.collect'),
    schema: {
      tags, summary: 'Take one payment for several bills of a student or their brothers and sisters, oldest first, on one receipt',
      body: z.object({
        invoiceIds: z.array(z.string().uuid()).min(1).max(40), amountPaise: z.number().int().min(100).max(1_000_000_000),
        method: z.enum(['cash', 'cheque', 'upi', 'bank_transfer', 'card']), reference: z.string().trim().max(80).optional(),
      }),
    },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    if (['cheque', 'bank_transfer'].includes(b.method) && !b.reference) throw badRequest('Enter the cheque / transaction reference.');
    const result = await withTenant(req, async (tx) => {
      const ids = [...new Set(b.invoiceIds)];
      // Locked in one order, so two counters cannot wait on each other.
      const bills = await orm(tx).select().from(invoices).where(inArray(invoices.id, ids)).orderBy(asc(invoices.id)).for('update');
      if (bills.length !== ids.length) throw notFound('Invoice');
      if (bills.some((i) => i.status === 'cancelled' || balanceOf(i) === 0)) throw badRequest('Choose only unpaid bills.');
      const members = new Set((await family(tx, bills[0]!.studentId)).map((m) => m.id));
      if (bills.some((i) => !members.has(i.studentId))) throw badRequest('These bills are not of one family.');
      const due = bills.reduce((t, i) => t + balanceOf(i), 0);
      if (b.amountPaise > due) throw badRequest(`Amount is more than the balance of the chosen bills (₹${(due / 100).toFixed(2)}).`);

      const batchId = randomUUID();
      let left = b.amountPaise;
      const parts: { paymentId: string; receiptNo: string; invoiceId: string; amountPaise: number }[] = [];
      for (const inv of [...bills].sort((x, y) => x.dueDate.localeCompare(y.dueDate) || x.number.localeCompare(y.number))) {
        if (!left) break;
        const part = Math.min(left, balanceOf(inv));
        const r = await recordPayment(tx, schoolId, { invoiceId: inv.id, amountPaise: part, method: b.method, reference: b.reference, receivedBy: authOf(req).userId, batchId });
        parts.push({ paymentId: r.paymentId, receiptNo: r.receiptNo, invoiceId: inv.id, amountPaise: part });
        left -= part;
      }
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'payment.collected_together', entity: 'payment', entityId: batchId, meta: { amountPaise: b.amountPaise, method: b.method, bills: parts.length } });
      return { batchId, payments: parts };
    });
    return reply.status(201).send(result);
  });

  app.get('/fees/batches/:id/receipt.pdf', { preHandler: read, schema: { tags, summary: 'One receipt for bills paid together', params: id } },
    async (req, reply) => {
      const parts = await withTenant(req, async (tx) => {
        const rows = await orm(tx).select({ id: payments.id }).from(payments).where(eq(payments.batchId, req.params.id)).orderBy(asc(payments.receiptNo));
        if (!rows.length) throw notFound('Receipt');
        const out = [];
        for (const r of rows) out.push(await loadReceipt(tx, r.id));
        return out;
      });
      const first = parts[0]!;
      await withLogo(req.server.deps.db, req.server.deps.config, first.school);
      const total = parts.reduce((t, p) => t + p.amountPaise, 0);
      const M = 30;
      const color = colourOf(first.school.brand);
      const pdf = await buildPdf({ size: 'A5', margin: M, info: { Title: `Receipt ${first.receiptNo}`, Author: first.schoolName } }, (doc) => {
        const W = doc.page.width - M * 2;
        let y = letterhead(doc, { ...first.school, board: null, brand: color }, 'FEE RECEIPT', first.receiptNo, M);
        y = factBox(doc, [
          ['Date', dateTimeText(first.paidAt)], ['Paid by', `${METHOD_NAME[first.method] ?? first.method}${first.reference ? ` | ${first.reference}` : ''}`],
        ], M, y, W, color) + 10;
        y = table(doc, [{ label: 'Receipt', width: 24 }, { label: 'Student and bill', width: 50 }, { label: 'Amount (Rs.)', width: 26, align: 'right' }],
          parts.map((p) => [p.receiptNo, `${p.firstName} ${p.lastName} (${p.className}-${p.sectionName}) · ${p.periodLabel}`, money(p.amountPaise)]),
          M, y, W, { brand: color, rowHeight: 16, size: 8, bottom: 150, footer: ['', 'Amount received', money(total)] }) + 12;
        line(doc, rupeesInWords(total), M, y, W, { size: 8.5, color: MUTED });
        signatures(doc, ['Received by / Authorised signatory'], M, doc.page.height - 58);
      }, { note: 'Computer-generated receipt. Please keep it for your records. Powered by VidyaOS', margin: M, pageNumbers: true });
      return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `inline; filename="${first.receiptNo}.pdf"`).send(pdf);
    });
};

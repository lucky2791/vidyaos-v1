import type { Tx } from '../../core/db.js';
import type { AuthContext } from '../../core/context.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { addDays, audit, enqueue, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { balanceOf, lateFeeFor, statusOf, totalOf } from './fees.domain.js';
import { and, asc, desc, eq, getTableColumns, gt, inArray, lt, ne, sql } from 'drizzle-orm';
import { orm, report } from '../../core/orm.js';
import { academicYears, classes, feeHeads, feeStructures, guardians, invoiceLines, invoices, paymentReversals, payments, sections, studentConcessions, studentFees, students, users } from '../../db/schema.js';

type Frequency = 'monthly' | 'quarterly' | 'annual' | 'one_time';

/** Formats a gap-free number like INV-2026-00042 from a per-school counter. */
async function nextDocNumber(tx: Tx, schoolId: string, prefix: string, kind: 'invoice' | 'receipt') {
  const year = new Date().getFullYear();
  const [next] = await report<{ n: number }>(tx, sql`select next_number(${schoolId}, ${`${kind}:${year}`}) as n`);
  const n = next!.n;
  return `${prefix}-${year}-${String(n).padStart(5, '0')}`;
}

interface BillLine { feeHeadId: string; name: string; amountPaise: number }
interface Concession { studentId: string; feeHeadId: string | null; kind: 'percent' | 'flat'; value: number; reason: string }

/** What the standing concessions take off a bill: never more than the line, or the bill, they apply to. */
export function concessionFor(lines: BillLine[], rules: Omit<Concession, 'studentId'>[]) {
  const subtotal = lines.reduce((t, l) => t + l.amountPaise, 0);
  const used: string[] = [];
  let off = 0;
  for (const r of rules) {
    const base = r.feeHeadId ? lines.filter((l) => l.feeHeadId === r.feeHeadId).reduce((t, l) => t + l.amountPaise, 0) : subtotal;
    const cut = Math.min(base, r.kind === 'percent' ? Math.round((base * r.value) / 100) : r.value);
    if (cut > 0) { off += cut; used.push(r.reason); }
  }
  return { paise: Math.min(off, subtotal), reason: used.join(', ') };
}

/**
 * Creates one invoice per active student for a billing period: the class amounts
 * of the current year, plus the student's own fees, less standing concessions.
 * Students who already have an invoice for the period are skipped.
 */
export async function generateInvoices(
  tx: Tx, schoolId: string,
  input: { periodLabel: string; issueDate: string; dueDate: string; frequencies: Frequency[]; classIds?: string[] },
) {
  const q = orm(tx);
  const [year] = await q.select({ id: academicYears.id }).from(academicYears).where(eq(academicYears.isCurrent, true));
  if (!year) throw badRequest('Set a current academic year first.');
  const { 'fees.invoice_prefix': prefix } = await getSettings(tx, schoolId, ['fees.invoice_prefix']);

  const billable = and(eq(feeHeads.isActive, true), inArray(feeHeads.frequency, input.frequencies));
  const classLines = await q.select({ classId: feeStructures.classId, feeHeadId: feeStructures.feeHeadId, name: feeHeads.name, amountPaise: feeStructures.amountPaise })
    .from(feeStructures).innerJoin(feeHeads, eq(feeHeads.id, feeStructures.feeHeadId))
    .where(and(eq(feeStructures.academicYearId, year.id), billable, gt(feeStructures.amountPaise, 0)));
  const ownLines = await q.select({ studentId: studentFees.studentId, feeHeadId: studentFees.feeHeadId, name: feeHeads.name, amountPaise: studentFees.amountPaise })
    .from(studentFees).innerJoin(feeHeads, eq(feeHeads.id, studentFees.feeHeadId)).where(billable);
  if (!classLines.length && !ownLines.length) throw badRequest('No fee amounts found for the selected classes and fee types.');

  const billedAlready = q.select({ one: sql`1` }).from(invoices)
    .where(and(eq(invoices.studentId, students.id), eq(invoices.periodLabel, input.periodLabel), ne(invoices.status, 'cancelled')));
  const pupils = await q.select({ id: students.id, classId: students.classId, billed: sql<boolean>`exists ${billedAlready}` })
    .from(students)
    .where(and(eq(students.status, 'active'), input.classIds?.length ? inArray(students.classId, input.classIds) : undefined))
    .orderBy(asc(students.classId), asc(students.rollNo));
  const rules = await q.select({
    studentId: studentConcessions.studentId, feeHeadId: studentConcessions.feeHeadId, kind: studentConcessions.kind, value: studentConcessions.value, reason: studentConcessions.reason,
  }).from(studentConcessions) as Concession[];

  const group = <T,>(rows: T[], key: (r: T) => string) => rows.reduce((m, r) => m.set(key(r), [...(m.get(key(r)) ?? []), r]), new Map<string, T[]>());
  const byClass = group([...classLines], (l) => l.classId);
  const byStudent = group([...ownLines], (l) => l.studentId);
  const rulesOf = group([...rules], (r) => r.studentId);

  let created = 0;
  let skipped = 0;
  for (const st of pupils) {
    const items: BillLine[] = [...(byClass.get(st.classId) ?? []), ...(byStudent.get(st.id) ?? [])];
    if (!items.length) continue;
    if (st.billed) { skipped++; continue; }
    const subtotal = items.reduce((t, l) => t + l.amountPaise, 0);
    const off = concessionFor(items, rulesOf.get(st.id) ?? []);
    const number = await nextDocNumber(tx, schoolId, prefix, 'invoice');
    const [inv] = await q.insert(invoices).values({
      schoolId, studentId: st.id, number, periodLabel: input.periodLabel, issueDate: input.issueDate, dueDate: input.dueDate,
      subtotalPaise: subtotal, discountPaise: off.paise, status: off.paise >= subtotal ? 'paid' : 'due',
    }).returning({ id: invoices.id });
    await q.insert(invoiceLines).values(items.map((l) => ({ schoolId, invoiceId: inv!.id, feeHeadId: l.feeHeadId, description: l.name, amountPaise: l.amountPaise })));
    // So the concession register can say why.
    if (off.paise) await audit(tx, null, { schoolId, userId: null, action: 'invoice.discounted', entity: 'invoice', entityId: inv!.id, meta: { amountPaise: off.paise, reason: off.reason } });
    created++;
  }
  if (!created && !skipped) throw badRequest('No fee amounts found for the selected classes and fee types.');
  return { created, skipped };
}

/** A bill for one student outside the usual run: admission fee, fine, books, or dues from before. */
export async function chargeStudent(
  tx: Tx, schoolId: string,
  c: { studentId: string; periodLabel: string; description: string; amountPaise: number; issueDate: string; dueDate: string },
) {
  const q = orm(tx);
  const [same] = await q.select({ id: invoices.id }).from(invoices)
    .where(and(eq(invoices.studentId, c.studentId), eq(invoices.periodLabel, c.periodLabel), ne(invoices.status, 'cancelled')));
  if (same) throw conflict(`This student already has a bill called "${c.periodLabel}". Give this one a different title.`);
  const { 'fees.invoice_prefix': prefix } = await getSettings(tx, schoolId, ['fees.invoice_prefix']);
  const number = await nextDocNumber(tx, schoolId, prefix, 'invoice');
  const [inv] = await q.insert(invoices)
    .values({ schoolId, studentId: c.studentId, number, periodLabel: c.periodLabel, issueDate: c.issueDate, dueDate: c.dueDate, subtotalPaise: c.amountPaise })
    .returning({ id: invoices.id });
  await q.insert(invoiceLines).values({ schoolId, invoiceId: inv!.id, description: c.description, amountPaise: c.amountPaise });
  return { id: inv!.id, number };
}

export async function getInvoice(tx: Tx, id: string) {
  const q = orm(tx);
  const [inv] = await q.select({
    ...getTableColumns(invoices), firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo,
    className: classes.name, sectionName: sections.name,
  }).from(invoices)
    .innerJoin(students, eq(students.id, invoices.studentId))
    .innerJoin(classes, eq(classes.id, students.classId))
    .innerJoin(sections, eq(sections.id, students.sectionId))
    .where(eq(invoices.id, id));
  if (!inv) throw notFound('Invoice');
  const lines = await q.select({ id: invoiceLines.id, description: invoiceLines.description, amountPaise: invoiceLines.amountPaise })
    .from(invoiceLines).where(eq(invoiceLines.invoiceId, id)).orderBy(desc(invoiceLines.amountPaise));
  const paid = await q.select({
    id: payments.id, amountPaise: payments.amountPaise, method: payments.method, gateway: payments.gateway, reference: payments.reference,
    receiptNo: payments.receiptNo, paidAt: payments.paidAt, receivedByName: users.name,
  }).from(payments).leftJoin(users, eq(users.id, payments.receivedBy)).where(eq(payments.invoiceId, id)).orderBy(asc(payments.paidAt));
  return { ...inv, totalPaise: totalOf(inv), balancePaise: balanceOf(inv), lines, payments: paid };
}

/** Parents may only touch invoices of their own children. */
export async function assertInvoiceAccess(tx: Tx, a: AuthContext, invoiceId: string) {
  if (!a.isParent) {
    if (!a.permissions.has('fees.read')) throw forbidden();
    return;
  }
  const [ok] = await orm(tx).select({ id: invoices.id }).from(invoices)
    .innerJoin(guardians, eq(guardians.studentId, invoices.studentId))
    .where(and(eq(invoices.id, invoiceId), eq(guardians.userId, a.userId)));
  if (!ok) throw notFound('Invoice');
}

export interface PaymentInput {
  invoiceId: string;
  amountPaise: number;
  method: 'upi' | 'card' | 'netbanking' | 'cash' | 'cheque' | 'bank_transfer';
  gateway?: string | null;
  gatewayPaymentId?: string | null;
  reference?: string | null;
  receivedBy?: string | null;
  paidAt?: string | null;
  /** Set when several bills are paid together. */
  batchId?: string | null;
}

/** Records a payment against an invoice (locks the invoice row), issues a receipt number, notifies guardians. */
export async function recordPayment(tx: Tx, schoolId: string, p: PaymentInput) {
  const q = orm(tx);
  if (p.gatewayPaymentId) {
    // A payment taken back is still a payment already seen: a repeated webhook must not add it again.
    const [dup] = await q.select({ id: payments.id, receiptNo: payments.receiptNo }).from(payments).where(eq(payments.gatewayPaymentId, p.gatewayPaymentId))
      .unionAll(q.select({ id: paymentReversals.paymentId, receiptNo: paymentReversals.receiptNo }).from(paymentReversals)
        .where(eq(paymentReversals.gatewayPaymentId, p.gatewayPaymentId)));
    if (dup) return { paymentId: dup.id, receiptNo: dup.receiptNo, duplicate: true };
  }
  const [inv] = await q.select().from(invoices).where(eq(invoices.id, p.invoiceId)).for('update');
  if (!inv) throw notFound('Invoice');
  if (inv.status === 'cancelled') throw conflict('This invoice is cancelled.');
  const balance = balanceOf(inv);
  if (balance === 0) throw conflict('This invoice is already fully paid.');
  if (p.amountPaise > balance) throw badRequest(`Amount is more than the balance (₹${(balance / 100).toFixed(2)}).`);

  const s = await getSettings(tx, schoolId, ['fees.receipt_prefix', 'fees.grace_days', 'school.timezone']);
  const receiptNo = await nextDocNumber(tx, schoolId, s['fees.receipt_prefix'], 'receipt');
  const [pay] = await q.insert(payments).values({
    schoolId, invoiceId: inv.id, studentId: inv.studentId, amountPaise: p.amountPaise, method: p.method, gateway: p.gateway ?? null,
    gatewayPaymentId: p.gatewayPaymentId ?? null, reference: p.reference ?? null, receiptNo, receivedBy: p.receivedBy ?? null,
    // The database reads the date given as text.
    paidAt: p.paidAt ? sql`${p.paidAt}` : sql`now()`, batchId: p.batchId ?? null,
  }).returning({ id: payments.id });
  const paid = inv.paidPaise + p.amountPaise;
  const today = todayIn(s['school.timezone']);
  const status = statusOf({ ...inv, paidPaise: paid }, today, addDays(inv.dueDate, s['fees.grace_days']));
  await q.update(invoices).set({ paidPaise: paid, status }).where(eq(invoices.id, inv.id));
  await enqueue(tx, schoolId, 'payment.received', { paymentId: pay!.id });
  return { paymentId: pay!.id, receiptNo, duplicate: false, invoiceStatus: status };
}

/**
 * Daily job: marks invoices past due+grace as overdue and adds the late fee once.
 * Idempotent — an invoice that already carries a late fee is not charged again.
 */
export async function applyOverdue(tx: Tx, schoolId: string) {
  const s = await getSettings(tx, schoolId, ['school.timezone', 'fees.grace_days', 'fees.late_fee_type', 'fees.late_fee_value']);
  const today = todayIn(s['school.timezone']);
  const cutoff = addDays(today, -s['fees.grace_days']);
  const q = orm(tx);
  const due = await q.select({ id: invoices.id, subtotalPaise: invoices.subtotalPaise, lateFeePaise: invoices.lateFeePaise }).from(invoices)
    .where(and(eq(invoices.schoolId, schoolId), inArray(invoices.status, ['due', 'partial']), lt(invoices.dueDate, cutoff)));
  for (const inv of due) {
    const late = inv.lateFeePaise > 0 ? inv.lateFeePaise : lateFeeFor(inv.subtotalPaise, s['fees.late_fee_type'] as any, s['fees.late_fee_value']);
    await q.update(invoices).set({ status: 'overdue', lateFeePaise: late }).where(eq(invoices.id, inv.id));
  }
  return { updated: due.length };
}

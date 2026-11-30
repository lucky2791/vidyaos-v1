import type { Tx } from '../../core/db.js';
import type { AuthContext } from '../../core/context.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { addDays, audit, enqueue, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { balanceOf, lateFeeFor, statusOf, totalOf } from './fees.domain.js';

type Frequency = 'monthly' | 'quarterly' | 'annual' | 'one_time';

/** Formats a gap-free number like INV-2026-00042 from a per-school counter. */
async function nextDocNumber(tx: Tx, schoolId: string, prefix: string, kind: 'invoice' | 'receipt') {
  const year = new Date().getFullYear();
  const [{ n }] = await tx<{ n: number }[]>`select next_number(${schoolId}, ${`${kind}:${year}`}) as n`;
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
  const [year] = await tx<{ id: string }[]>`select id from academic_years where is_current`;
  if (!year) throw badRequest('Set a current academic year first.');
  const { 'fees.invoice_prefix': prefix } = await getSettings(tx, schoolId, ['fees.invoice_prefix']);

  const classLines = await tx<(BillLine & { classId: string })[]>`
    select fs.class_id, fs.fee_head_id, fh.name, fs.amount_paise
    from fee_structures fs join fee_heads fh on fh.id = fs.fee_head_id
    where fs.academic_year_id = ${year.id} and fh.is_active and fh.frequency in ${tx(input.frequencies)} and fs.amount_paise > 0`;
  const ownLines = await tx<(BillLine & { studentId: string })[]>`
    select sf.student_id, sf.fee_head_id, fh.name, sf.amount_paise
    from student_fees sf join fee_heads fh on fh.id = sf.fee_head_id
    where fh.is_active and fh.frequency in ${tx(input.frequencies)}`;
  if (!classLines.length && !ownLines.length) throw badRequest('No fee amounts found for the selected classes and fee types.');

  const students = await tx<{ id: string; classId: string; billed: boolean }[]>`
    select st.id, st.class_id, exists (select 1 from invoices i where i.student_id = st.id and i.period_label = ${input.periodLabel} and i.status <> 'cancelled') as billed
    from students st where st.status = 'active' ${input.classIds?.length ? tx`and st.class_id in ${tx(input.classIds)}` : tx``}
    order by st.class_id, st.roll_no`;
  const rules = await tx<Concession[]>`select student_id, fee_head_id, kind, value, reason from student_concessions`;

  const group = <T,>(rows: T[], key: (r: T) => string) => rows.reduce((m, r) => m.set(key(r), [...(m.get(key(r)) ?? []), r]), new Map<string, T[]>());
  const byClass = group([...classLines], (l) => l.classId);
  const byStudent = group([...ownLines], (l) => l.studentId);
  const rulesOf = group([...rules], (r) => r.studentId);

  let created = 0;
  let skipped = 0;
  for (const st of students) {
    const items: BillLine[] = [...(byClass.get(st.classId) ?? []), ...(byStudent.get(st.id) ?? [])];
    if (!items.length) continue;
    if (st.billed) { skipped++; continue; }
    const subtotal = items.reduce((t, l) => t + l.amountPaise, 0);
    const off = concessionFor(items, rulesOf.get(st.id) ?? []);
    const number = await nextDocNumber(tx, schoolId, prefix, 'invoice');
    const [inv] = await tx<{ id: string }[]>`
      insert into invoices (school_id, student_id, number, period_label, issue_date, due_date, subtotal_paise, discount_paise, status)
      values (${schoolId}, ${st.id}, ${number}, ${input.periodLabel}, ${input.issueDate}, ${input.dueDate}, ${subtotal}, ${off.paise},
        ${off.paise >= subtotal ? 'paid' : 'due'}) returning id`;
    await tx`insert into invoice_lines ${tx(items.map((l) => ({
      school_id: schoolId, invoice_id: inv!.id, fee_head_id: l.feeHeadId, description: l.name, amount_paise: l.amountPaise,
    })) as any)}`;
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
  const [same] = await tx`select 1 from invoices where student_id = ${c.studentId} and period_label = ${c.periodLabel} and status <> 'cancelled'`;
  if (same) throw conflict(`This student already has a bill called "${c.periodLabel}". Give this one a different title.`);
  const { 'fees.invoice_prefix': prefix } = await getSettings(tx, schoolId, ['fees.invoice_prefix']);
  const number = await nextDocNumber(tx, schoolId, prefix, 'invoice');
  const [inv] = await tx<{ id: string }[]>`
    insert into invoices (school_id, student_id, number, period_label, issue_date, due_date, subtotal_paise)
    values (${schoolId}, ${c.studentId}, ${number}, ${c.periodLabel}, ${c.issueDate}, ${c.dueDate}, ${c.amountPaise}) returning id`;
  await tx`insert into invoice_lines (school_id, invoice_id, description, amount_paise) values (${schoolId}, ${inv!.id}, ${c.description}, ${c.amountPaise})`;
  return { id: inv!.id, number };
}

export async function getInvoice(tx: Tx, id: string) {
  const [inv] = await tx<any[]>`
    select i.*, st.first_name, st.last_name, st.admission_no, st.id as student_id, c.name as class_name, se.name as section_name
    from invoices i join students st on st.id = i.student_id join classes c on c.id = st.class_id join sections se on se.id = st.section_id
    where i.id = ${id}`;
  if (!inv) throw notFound('Invoice');
  const lines = await tx`select id, description, amount_paise from invoice_lines where invoice_id = ${id} order by amount_paise desc`;
  const payments = await tx`
    select p.id, p.amount_paise, p.method, p.gateway, p.reference, p.receipt_no, p.paid_at, u.name as received_by_name
    from payments p left join users u on u.id = p.received_by where p.invoice_id = ${id} order by p.paid_at`;
  return { ...inv, totalPaise: totalOf(inv), balancePaise: balanceOf(inv), lines, payments };
}

/** Parents may only touch invoices of their own children. */
export async function assertInvoiceAccess(tx: Tx, a: AuthContext, invoiceId: string) {
  if (!a.isParent) {
    if (!a.permissions.has('fees.read')) throw forbidden();
    return;
  }
  const [ok] = await tx`
    select 1 from invoices i join guardians g on g.student_id = i.student_id where i.id = ${invoiceId} and g.user_id = ${a.userId}`;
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
  if (p.gatewayPaymentId) {
    // A payment taken back is still a payment already seen: a repeated webhook must not add it again.
    const [dup] = await tx`select id, receipt_no from payments where gateway_payment_id = ${p.gatewayPaymentId}
      union all select payment_id, receipt_no from payment_reversals where gateway_payment_id = ${p.gatewayPaymentId}`;
    if (dup) return { paymentId: dup.id as string, receiptNo: dup.receiptNo as string, duplicate: true };
  }
  const [inv] = await tx<any[]>`select * from invoices where id = ${p.invoiceId} for update`;
  if (!inv) throw notFound('Invoice');
  if (inv.status === 'cancelled') throw conflict('This invoice is cancelled.');
  const balance = balanceOf(inv);
  if (balance === 0) throw conflict('This invoice is already fully paid.');
  if (p.amountPaise > balance) throw badRequest(`Amount is more than the balance (₹${(balance / 100).toFixed(2)}).`);

  const s = await getSettings(tx, schoolId, ['fees.receipt_prefix', 'fees.grace_days', 'school.timezone']);
  const receiptNo = await nextDocNumber(tx, schoolId, s['fees.receipt_prefix'], 'receipt');
  const [pay] = await tx<{ id: string }[]>`
    insert into payments (school_id, invoice_id, student_id, amount_paise, method, gateway, gateway_payment_id, reference, receipt_no, received_by, paid_at, batch_id)
    values (${schoolId}, ${inv.id}, ${inv.studentId}, ${p.amountPaise}, ${p.method}, ${p.gateway ?? null}, ${p.gatewayPaymentId ?? null},
            ${p.reference ?? null}, ${receiptNo}, ${p.receivedBy ?? null}, ${p.paidAt ?? tx`now()`}, ${p.batchId ?? null})
    returning id`;
  const paid = inv.paidPaise + p.amountPaise;
  const today = todayIn(s['school.timezone']);
  const status = statusOf({ ...inv, paidPaise: paid }, today, addDays(inv.dueDate, s['fees.grace_days']));
  await tx`update invoices set paid_paise = ${paid}, status = ${status} where id = ${inv.id}`;
  await enqueue(tx, schoolId, 'payment.received', { paymentId: pay.id });
  return { paymentId: pay.id, receiptNo, duplicate: false, invoiceStatus: status };
}

/**
 * Daily job: marks invoices past due+grace as overdue and adds the late fee once.
 * Idempotent — an invoice that already carries a late fee is not charged again.
 */
export async function applyOverdue(tx: Tx, schoolId: string) {
  const s = await getSettings(tx, schoolId, ['school.timezone', 'fees.grace_days', 'fees.late_fee_type', 'fees.late_fee_value']);
  const today = todayIn(s['school.timezone']);
  const cutoff = addDays(today, -s['fees.grace_days']);
  const due = await tx<any[]>`
    select id, subtotal_paise, late_fee_paise from invoices
    where school_id = ${schoolId} and status in ('due', 'partial') and due_date < ${cutoff}`;
  for (const inv of due) {
    const late = inv.lateFeePaise > 0 ? inv.lateFeePaise : lateFeeFor(inv.subtotalPaise, s['fees.late_fee_type'] as any, s['fees.late_fee_value']);
    await tx`update invoices set status = 'overdue', late_fee_paise = ${late} where id = ${inv.id}`;
  }
  return { updated: due.length };
}

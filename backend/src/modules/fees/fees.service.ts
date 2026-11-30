import type { Tx } from '../../core/db.js';
import type { AuthContext } from '../../core/context.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { addDays, enqueue, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { balanceOf, lateFeeFor, statusOf, totalOf } from './fees.domain.js';

type Frequency = 'monthly' | 'quarterly' | 'annual' | 'one_time';

/** Formats a gap-free number like INV-2026-00042 from a per-school counter. */
async function nextDocNumber(tx: Tx, schoolId: string, prefix: string, kind: 'invoice' | 'receipt') {
  const year = new Date().getFullYear();
  const [{ n }] = await tx<{ n: number }[]>`select next_number(${schoolId}, ${`${kind}:${year}`}) as n`;
  return `${prefix}-${year}-${String(n).padStart(5, '0')}`;
}

/**
 * Creates one invoice per active student for a billing period, from the current
 * year's fee structure. Students who already have an invoice for the period are skipped.
 */
export async function generateInvoices(
  tx: Tx, schoolId: string,
  input: { periodLabel: string; issueDate: string; dueDate: string; frequencies: Frequency[]; classIds?: string[] },
) {
  const [year] = await tx<{ id: string }[]>`select id from academic_years where is_current`;
  if (!year) throw badRequest('Set a current academic year first.');
  const { 'fees.invoice_prefix': prefix } = await getSettings(tx, schoolId, ['fees.invoice_prefix']);

  const lines = await tx<{ classId: string; feeHeadId: string; name: string; amountPaise: number }[]>`
    select fs.class_id, fs.fee_head_id, fh.name, fs.amount_paise
    from fee_structures fs join fee_heads fh on fh.id = fs.fee_head_id
    where fs.academic_year_id = ${year.id} and fh.is_active and fh.frequency in ${tx(input.frequencies)} and fs.amount_paise > 0
      ${input.classIds?.length ? tx`and fs.class_id in ${tx(input.classIds)}` : tx``}`;
  type Line = (typeof lines)[number];
  const byClass = new Map<string, Line[]>();
  for (const l of lines as Line[]) byClass.set(l.classId, [...(byClass.get(l.classId) ?? []), l]);
  if (!byClass.size) throw badRequest('No fee structure amounts found for the selected classes and fee types.');

  const students = await tx<{ id: string; classId: string }[]>`
    select st.id, st.class_id from students st
    where st.status = 'active' and st.class_id in ${tx([...byClass.keys()])}
      and not exists (select 1 from invoices i where i.student_id = st.id and i.period_label = ${input.periodLabel} and i.status <> 'cancelled')
    order by st.class_id, st.roll_no`;

  for (const st of students) {
    const items = byClass.get(st.classId)!;
    const subtotal = items.reduce((s, l) => s + l.amountPaise, 0);
    const number = await nextDocNumber(tx, schoolId, prefix, 'invoice');
    const [inv] = await tx<{ id: string }[]>`
      insert into invoices (school_id, student_id, number, period_label, issue_date, due_date, subtotal_paise)
      values (${schoolId}, ${st.id}, ${number}, ${input.periodLabel}, ${input.issueDate}, ${input.dueDate}, ${subtotal}) returning id`;
    await tx`insert into invoice_lines ${tx(items.map((l) => ({
      school_id: schoolId, invoice_id: inv.id, fee_head_id: l.feeHeadId, description: l.name, amount_paise: l.amountPaise,
    })) as any)}`;
  }
  const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from students where status = 'active' and class_id in ${tx([...byClass.keys()])}`;
  return { created: students.length, skipped: total - students.length };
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
    insert into payments (school_id, invoice_id, student_id, amount_paise, method, gateway, gateway_payment_id, reference, receipt_no, received_by, paid_at)
    values (${schoolId}, ${inv.id}, ${inv.studentId}, ${p.amountPaise}, ${p.method}, ${p.gateway ?? null}, ${p.gatewayPaymentId ?? null},
            ${p.reference ?? null}, ${receiptNo}, ${p.receivedBy ?? null}, ${p.paidAt ?? tx`now()`})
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

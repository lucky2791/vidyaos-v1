import type { Tx } from '../../core/db.js';
import { badRequest, notFound } from '../../core/errors.js';
import { addDays, enqueue, formatINR, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { balanceOf } from '../fees/fees.domain.js';

export interface ReversalInput {
  paymentId: string;
  kind: 'mistake' | 'bounced' | 'refunded';
  reason: string;
  refundMethod?: string;
  refundReference?: string;
  userId: string;
}

export function checkReversal(p: { gateway: string | null; method: string }, r: { kind: string; refundMethod?: string }) {
  // Money taken through a gateway did arrive, so it can only be given back.
  if (p.gateway && r.kind !== 'refunded') throw badRequest('An online payment can only be marked as refunded.');
  if (r.kind === 'bounced' && p.method !== 'cheque') throw badRequest('Only a cheque payment can bounce.');
  if (r.kind === 'refunded' && !r.refundMethod) throw badRequest('Choose how the money was returned.');
}

/**
 * Takes a payment back: it moves to payment_reversals and the bill is owed again.
 * Nothing is sent to a payment gateway; the school returns the money itself and
 * records it here.
 */
export async function reversePayment(tx: Tx, schoolId: string, r: ReversalInput) {
  const [found] = await tx<{ invoiceId: string }[]>`select invoice_id from payments where id = ${r.paymentId}`;
  if (!found) throw notFound('Payment');
  // The bill is locked first, in the same order as when a payment is recorded.
  const [inv] = await tx<any[]>`select * from invoices where id = ${found.invoiceId} for update`;
  const [p] = await tx<any[]>`select * from payments where id = ${r.paymentId} for update`;
  if (!p) throw notFound('Payment');

  checkReversal(p, r);

  const s = await getSettings(tx, schoolId, ['school.timezone', 'fees.grace_days']);
  const today = todayIn(s['school.timezone']);
  await tx`
    insert into payment_reversals (school_id, payment_id, invoice_id, student_id, amount_paise, method, gateway, gateway_payment_id, reference,
      receipt_no, received_by, paid_at, kind, reason, refund_method, refund_reference, reversed_by, reversed_on)
    values (${schoolId}, ${p.id}, ${p.invoiceId}, ${p.studentId}, ${p.amountPaise}, ${p.method}, ${p.gateway}, ${p.gatewayPaymentId}, ${p.reference},
      ${p.receiptNo}, ${p.receivedBy}, ${p.paidAt}, ${r.kind}, ${r.reason}, ${r.kind === 'refunded' ? r.refundMethod! : null},
      ${r.kind === 'refunded' ? r.refundReference ?? null : null}, ${r.userId}, ${today})`;
  await tx`delete from payments where id = ${p.id}`;

  const paid = Math.max(0, inv.paidPaise - p.amountPaise);
  const owed = balanceOf({ ...inv, paidPaise: paid });
  // A bill that never carried a late fee goes back to due: the daily job then applies the school's rule.
  const late = today > addDays(inv.dueDate, s['fees.grace_days']) && inv.lateFeePaise > 0;
  const status = owed === 0 ? 'paid' : late ? 'overdue' : paid > 0 ? 'partial' : 'due';
  await tx`update invoices set paid_paise = ${paid}, status = ${status} where id = ${inv.id}`;

  const guardians = await tx<{ userId: string }[]>`select user_id from guardians where student_id = ${p.studentId}`;
  if (guardians.length) {
    await enqueue(tx, schoolId, 'notify', {
      userIds: guardians.map((g) => g.userId), kind: 'fee',
      title: `Receipt ${p.receiptNo} ${r.kind === 'refunded' ? 'refunded' : 'cancelled'}`,
      body: `${formatINR(p.amountPaise)} for ${inv.number}: ${r.kind === 'bounced' ? 'the cheque bounced' : r.kind === 'refunded' ? 'the amount was returned' : 'the entry was a mistake'}.`,
      link: '/fees',
    });
  }
  return { invoiceId: inv.id as string, receiptNo: p.receiptNo as string, amountPaise: p.amountPaise as number };
}

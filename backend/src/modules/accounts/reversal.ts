import type { Tx } from '../../core/db.js';
import { badRequest, notFound } from '../../core/errors.js';
import { addDays, enqueue, formatINR, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { balanceOf } from '../fees/fees.domain.js';
import { eq } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { guardians, invoices, paymentReversals, payments } from '../../db/schema.js';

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
  const q = orm(tx);
  const [found] = await q.select({ invoiceId: payments.invoiceId }).from(payments).where(eq(payments.id, r.paymentId));
  if (!found) throw notFound('Payment');
  // The bill is locked first, in the same order as when a payment is recorded.
  const [bill] = await q.select().from(invoices).where(eq(invoices.id, found.invoiceId)).for('update');
  const inv = bill!;
  const [p] = await q.select().from(payments).where(eq(payments.id, r.paymentId)).for('update');
  if (!p) throw notFound('Payment');

  checkReversal(p, r);

  const s = await getSettings(tx, schoolId, ['school.timezone', 'fees.grace_days']);
  const today = todayIn(s['school.timezone']);
  await q.insert(paymentReversals).values({
    schoolId, paymentId: p.id, invoiceId: p.invoiceId, studentId: p.studentId, amountPaise: p.amountPaise, method: p.method, gateway: p.gateway,
    gatewayPaymentId: p.gatewayPaymentId, reference: p.reference, receiptNo: p.receiptNo, receivedBy: p.receivedBy, paidAt: p.paidAt,
    kind: r.kind, reason: r.reason, refundMethod: r.kind === 'refunded' ? r.refundMethod! : null,
    refundReference: r.kind === 'refunded' ? r.refundReference ?? null : null, reversedBy: r.userId, reversedOn: today,
  });
  await q.delete(payments).where(eq(payments.id, p.id));

  const paid = Math.max(0, inv.paidPaise - p.amountPaise);
  const owed = balanceOf({ ...inv, paidPaise: paid });
  // A bill that never carried a late fee goes back to due: the daily job then applies the school's rule.
  const late = today > addDays(inv.dueDate, s['fees.grace_days']) && inv.lateFeePaise > 0;
  const status = owed === 0 ? 'paid' : late ? 'overdue' : paid > 0 ? 'partial' : 'due';
  await q.update(invoices).set({ paidPaise: paid, status }).where(eq(invoices.id, inv.id));

  const parents = await q.select({ userId: guardians.userId }).from(guardians).where(eq(guardians.studentId, p.studentId));
  if (parents.length) {
    await enqueue(tx, schoolId, 'notify', {
      userIds: parents.map((g) => g.userId), kind: 'fee',
      title: `Receipt ${p.receiptNo} ${r.kind === 'refunded' ? 'refunded' : 'cancelled'}`,
      body: `${formatINR(p.amountPaise)} for ${inv.number}: ${r.kind === 'bounced' ? 'the cheque bounced' : r.kind === 'refunded' ? 'the amount was returned' : 'the entry was a mistake'}.`,
      link: '/fees',
    });
  }
  return { invoiceId: inv.id, receiptNo: p.receiptNo, amountPaise: p.amountPaise };
}

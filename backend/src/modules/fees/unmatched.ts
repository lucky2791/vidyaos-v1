import { and, arrayContains, eq, sql } from 'drizzle-orm';
import type { Config } from '../../config.js';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { auditLog, invoices, paymentReversals, payments, roles, users } from '../../db/schema.js';
import { audit, formatINR } from '../../core/util.js';
import { notifyUsers } from '../../jobs/notify.js';
import { balanceOf } from './fees.domain.js';

/**
 * The gateway took money that the bill cannot take (already paid at the counter,
 * cancelled, or less is due). Refusing it would only make it retry and
 * leave no trace, so it is noted in the audit log and the people who collect
 * fees are told to refund or adjust it. Returns true when handled this way.
 */
export async function noteUnmatched(tx: Tx, config: Config, schoolId: string, p: { invoiceId: string; amountPaise: number; gatewayPaymentId: string }) {
  const q = orm(tx);
  const [recorded] = await q.select({ one: sql`1` }).from(payments).where(eq(payments.gatewayPaymentId, p.gatewayPaymentId))
    .unionAll(q.select({ one: sql`1` }).from(paymentReversals).where(eq(paymentReversals.gatewayPaymentId, p.gatewayPaymentId)));
  if (recorded) return false;
  const [inv] = await q.select().from(invoices).where(eq(invoices.id, p.invoiceId)).for('update');
  if (!inv || (inv.status !== 'cancelled' && p.amountPaise <= balanceOf(inv))) return false;
  const [noted] = await q.select({ id: auditLog.id }).from(auditLog)
    .where(and(eq(auditLog.schoolId, schoolId), eq(auditLog.action, 'payment.needs_review'), sql`${auditLog.meta}->>'gatewayPaymentId' = ${p.gatewayPaymentId}`));
  if (noted) return true;
  await audit(tx, null, { schoolId, userId: null, action: 'payment.needs_review', entity: 'invoice', entityId: p.invoiceId, meta: { ...p, invoice: inv.number } });
  const gateway = p.gatewayPaymentId.startsWith('cf_') ? 'Cashfree' : 'Razorpay';
  const staff = await q.select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.status, 'active'), arrayContains(roles.permissions, ['fees.collect'])));
  await notifyUsers(tx, config, schoolId, {
    userIds: staff.map((s) => s.id), kind: 'payment.review',
    title: `Online payment needs attention · ${formatINR(p.amountPaise)}`,
    body: `${gateway} payment ${p.gatewayPaymentId} for ${inv.number} was not added: the bill cannot take it. Refund it from your ${gateway} dashboard or adjust it.`,
    link: '/fees',
  });
  return true;
}

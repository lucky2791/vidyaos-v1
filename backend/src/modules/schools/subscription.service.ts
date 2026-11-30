import type { Tx } from '../../core/db.js';
import { addDaysTo } from '../../core/subscription.js';
import { audit, todayIn } from '../../core/util.js';
import { issueInvoice } from './taxinvoice.js';

const addMonths = (date: string, months: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
};

/**
 * Records a verified plan payment once and extends the school's paid period. Time
 * already paid for is kept: the new period starts after it. Needs platform scope.
 * Safe to call again (browser and webhook may both report one payment).
 */
export async function applySubscriptionPayment(tx: Tx, gatewayOrderId: string, paymentId: string) {
  const [p] = await tx<{ id: string; schoolId: string; planKey: string; cycle: string; amountPaise: number; basePaise: number; gstPaise: number; gateway: string; students: number; status: string; periodTo: string | null; reference: string | null }[]>`
    select id, school_id, plan_key, cycle, amount_paise, base_paise, gst_paise, gateway, students, status, period_to, reference from subscription_payments where gateway_order_id = ${gatewayOrderId} for update`;
  if (!p) return null;
  if (p.status === 'paid') return { paidUntil: p.periodTo };
  const [school] = await tx<{ paidUntil: string | null }[]>`select paid_until from schools where id = ${p.schoolId} for update`;
  const today = todayIn('Asia/Kolkata');
  const from = school!.paidUntil && school!.paidUntil >= today ? addDaysTo(school!.paidUntil, 1) : today;
  const until = addDaysTo(addMonths(from, p.cycle === 'yearly' ? 12 : 1), -1);
  await tx`update schools set plan = ${p.planKey}, paid_until = ${until} where id = ${p.schoolId}`;
  await tx`update subscription_payments set status = 'paid', gateway_payment_id = ${paymentId}, period_from = ${from}, period_to = ${until}, paid_at = now() where id = ${p.id}`;
  await audit(tx, null, { schoolId: p.schoolId, userId: null, action: 'subscription.paid', entity: 'school', entityId: p.schoolId, meta: { plan: p.planKey, cycle: p.cycle, amountPaise: p.amountPaise, until } });
  await issueInvoice(tx, {
    schoolId: p.schoolId, source: 'renewal', sourceId: p.id, basePaise: p.basePaise, gstPaise: p.gstPaise, paymentId: p.reference ?? paymentId, test: p.gateway === 'mock',
    description: `VidyaOS ${p.planKey} plan, ${p.students} students, ${from} to ${until}`,
  });
  return { paidUntil: until };
}

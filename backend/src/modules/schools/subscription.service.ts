import { eq, sql } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { schools, subscriptionPayments } from '../../db/schema.js';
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
  const q = orm(tx);
  const [p] = await q.select().from(subscriptionPayments).where(eq(subscriptionPayments.gatewayOrderId, gatewayOrderId)).for('update');
  if (!p) return null;
  if (p.status === 'paid') return { paidUntil: p.periodTo };
  const [school] = await q.select({ paidUntil: schools.paidUntil }).from(schools).where(eq(schools.id, p.schoolId)).for('update');
  const today = todayIn('Asia/Kolkata');
  const from = school!.paidUntil && school!.paidUntil >= today ? addDaysTo(school!.paidUntil, 1) : today;
  const until = addDaysTo(addMonths(from, p.cycle === 'yearly' ? 12 : 1), -1);
  await q.update(schools).set({ plan: p.planKey, paidUntil: until }).where(eq(schools.id, p.schoolId));
  await q.update(subscriptionPayments).set({ status: 'paid', gatewayPaymentId: paymentId, periodFrom: from, periodTo: until, paidAt: sql`now()` })
    .where(eq(subscriptionPayments.id, p.id));
  await audit(tx, null, { schoolId: p.schoolId, userId: null, action: 'subscription.paid', entity: 'school', entityId: p.schoolId, meta: { plan: p.planKey, cycle: p.cycle, amountPaise: p.amountPaise, until } });
  await issueInvoice(tx, {
    schoolId: p.schoolId, source: 'renewal', sourceId: p.id, basePaise: p.basePaise, gstPaise: p.gstPaise, paymentId: p.reference ?? paymentId, test: p.gateway === 'mock',
    description: `VidyaOS ${p.planKey} plan, ${p.students} students, ${from} to ${until}`,
  });
  return { paidUntil: until };
}

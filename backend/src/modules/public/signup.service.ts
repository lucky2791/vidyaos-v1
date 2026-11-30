import type { Tx } from '../../core/db.js';
import { AppError } from '../../core/errors.js';
import { audit, enqueue, todayIn } from '../../core/util.js';
import { cashfreeGateway, mockGateway, razorpayGateway } from '../fees/gateways.js';
import type { Runtime } from '../integrations/integrations.service.js';
import { provisionSchool } from '../schools/schools.service.js';
import { issueInvoice } from '../schools/taxinvoice.js';
import { eq } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { plans, platformSettings, schools, signupOrders } from '../../db/schema.js';

export type Cycle = 'monthly' | 'yearly' | 'trial';

export interface Plan {
  key: string; name: string; tagline: string; features: string[]; pricePaise: number; minYearlyPaise: number;
  studentLimit: number | null; trialDays: number; isPublic: boolean; selfServe: boolean; popular: boolean; sort: number;
}

export const gstPercent = async (tx: Tx) => {
  const [row] = await orm(tx).select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, 'billing.gst_percent'));
  const n = Number(row?.value ?? 18);
  return Number.isFinite(n) && n >= 0 && n <= 40 ? n : 18;
};

/**
 * What a purchase costs. The price is per student per year; a monthly payment is a
 * tenth of that, so paying for a year gives two months free. Worked out on the
 * server only: nothing the browser sends can change the amount.
 */
export function quote(plan: Plan, students: number, cycle: 'monthly' | 'yearly', gst: number) {
  const yearly = Math.max(plan.pricePaise * students, plan.pricePaise > 0 ? plan.minYearlyPaise : 0);
  const basePaise = cycle === 'yearly' ? yearly : Math.ceil(yearly / 10);
  const gstPaise = Math.round((basePaise * gst) / 100);
  return { basePaise, gstPaise, amountPaise: basePaise + gstPaise };
}

/**
 * Which gateway takes plan payments: the one chosen on the Integrations screen when
 * its keys are saved. Without keys, the test gateway, and only when explicitly
 * allowed and never in production, because it would let anyone get a paid school.
 */
export function signupGateway(rc: Runtime) {
  const chosen = rc.keys['payments.provider'] ?? 'razorpay';
  if (chosen === 'cashfree' && rc.keys['cashfree.app_id'] && rc.keys['cashfree.secret_key']) {
    return cashfreeGateway(rc.keys['cashfree.app_id'], rc.keys['cashfree.secret_key'], rc.keys['cashfree.mode'] === 'production' ? 'production' : 'sandbox');
  }
  if (chosen === 'razorpay' && rc.RAZORPAY_KEY_ID && rc.RAZORPAY_KEY_SECRET) return razorpayGateway(rc.RAZORPAY_KEY_ID, rc.RAZORPAY_KEY_SECRET);
  if (rc.SIGNUP_TEST_PAYMENTS && rc.NODE_ENV !== 'production') return mockGateway(rc.MOCK_GATEWAY_SECRET);
  return null;
}

/** A school code from its name, made unique. */
export async function freeCode(tx: Tx, name: string, city: string) {
  const letters = (s: string) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  const base = `${letters(name).map((w) => w[0]).join('').slice(0, 5) || 'SCH'}-${(letters(city).join('') || 'IN').slice(0, 3)}`.padEnd(4, 'X');
  for (let n = 0; n < 200; n++) {
    const code = n ? `${base}-${n + 1}` : base;
    const [taken] = await orm(tx).select({ id: schools.id }).from(schools).where(eq(schools.code, code));
    if (!taken) return code;
  }
  throw new AppError(409, 'CONFLICT', 'Could not choose a school code. Please contact us.');
}

const addMonths = (date: string, months: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
};

/** The Indian school year runs April to March. */
export function academicYear(today = todayIn('Asia/Kolkata')) {
  const start = Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  return { name: `${start}-${String((start + 1) % 100).padStart(2, '0')}`, startsOn: `${start}-04-01`, endsOn: `${start + 1}-03-31` };
}

/**
 * Creates the school of a paid (or free trial) order, once. Safe to call again:
 * the browser and the payment webhook may both report the same payment.
 */
export async function provisionOrder(tx: Tx, orderId: string, paymentId: string | null) {
  const q = orm(tx);
  const [order] = await q.select().from(signupOrders).where(eq(signupOrders.id, orderId)).for('update');
  if (!order) throw new AppError(404, 'NOT_FOUND', 'Order not found.');
  if (order.status === 'provisioned') {
    const [school] = await q.select({ code: schools.code, name: schools.name }).from(schools).where(eq(schools.id, order.schoolId!));
    return { schoolName: school?.name ?? order.school.name, schoolCode: school?.code ?? '', adminEmail: order.adminEmail };
  }
  const code = await freeCode(tx, order.school.name, order.school.city);
  const created = await provisionSchool(tx, {
    code, ...order.school, plan: order.planKey,
    admin: { name: order.adminName, email: order.adminEmail, phone: order.adminPhone, passwordHash: order.passwordHash },
    academicYear: academicYear(),
  });
  const today = todayIn('Asia/Kolkata');
  const [plan] = await q.select({ trialDays: plans.trialDays }).from(plans).where(eq(plans.key, order.planKey));
  const paidUntil = order.cycle === 'yearly' ? addMonths(today, 12) : order.cycle === 'monthly' ? addMonths(today, 1)
    : new Date(Date.parse(`${today}T00:00:00Z`) + plan!.trialDays * 86_400_000).toISOString().slice(0, 10);
  await q.update(schools).set({ paidUntil }).where(eq(schools.id, created.schoolId));
  await q.update(signupOrders)
    .set({ status: 'provisioned', schoolId: created.schoolId, gatewayPaymentId: paymentId, paidAt: order.amountPaise > 0 ? new Date() : null })
    .where(eq(signupOrders.id, order.id));
  if (order.amountPaise > 0 && paymentId) {
    await issueInvoice(tx, {
      schoolId: created.schoolId, source: 'signup', sourceId: order.id, basePaise: order.basePaise, gstPaise: order.gstPaise, paymentId, test: order.gateway === 'mock',
      description: `VidyaOS ${order.planKey} plan, ${order.students} students, ${today} to ${paidUntil}`,
    });
  }
  await enqueue(tx, created.schoolId, 'mail', {
    to: order.adminEmail, subject: `${order.school.name} is ready on VidyaOS`,
    text: `Hello ${order.adminName},\n\n${order.school.name} has been created on VidyaOS.\nSchool code: ${code}\nSign in with this email address and the password you chose.\n\nEthersoftex Pvt Ltd\n+91 91707 04141`,
  });
  await audit(tx, null, { schoolId: created.schoolId, userId: created.adminUserId, action: 'platform.signup_completed', entity: 'school', entityId: created.schoolId, meta: { plan: order.planKey, cycle: order.cycle, amountPaise: order.amountPaise } });
  return { schoolName: order.school.name as string, schoolCode: code, adminEmail: order.adminEmail };
}

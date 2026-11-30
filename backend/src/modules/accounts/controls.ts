import type { FastifyRequest } from 'fastify';
import { authOf, schoolOf } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { addDays, audit, enqueue, formatINR, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { statusOf } from '../fees/fees.domain.js';
import { reversePayment, type ReversalInput } from './reversal.js';

/** Sets the concession of one bill (replacing any earlier one) and records why. */
export async function setDiscount(tx: Tx, schoolId: string, invoiceId: string, amountPaise: number) {
  const [inv] = await tx<any[]>`select * from invoices where id = ${invoiceId} for update`;
  if (!inv) throw notFound('Invoice');
  if (inv.status === 'cancelled') throw conflict('This invoice is cancelled.');
  if (amountPaise > inv.subtotalPaise + inv.lateFeePaise - inv.paidPaise) throw badRequest('Discount is more than the unpaid amount.');
  // A smaller concession can leave money owed again on a bill that was paid.
  const s = await getSettings(tx, schoolId, ['school.timezone', 'fees.grace_days']);
  const status = statusOf({ ...inv, discountPaise: amountPaise }, todayIn(s['school.timezone']), addDays(inv.dueDate, s['fees.grace_days']));
  await tx`update invoices set discount_paise = ${amountPaise}, status = ${status} where id = ${inv.id}`;
}

/** Whether this person's concession or reversal must wait for an administrator. */
export async function needsApproval(tx: Tx, req: FastifyRequest, kind: 'discount' | 'reversal') {
  if (authOf(req).permissions.has('settings.write')) return false;
  const key = kind === 'discount' ? 'fees.concession_approval' : 'fees.reversal_approval';
  const s = await getSettings(tx, schoolOf(req), [key]);
  return s[key] as boolean;
}

export async function requestApproval(tx: Tx, req: FastifyRequest, kind: 'discount' | 'reversal', targetId: string, payload: Record<string, unknown>, summary: string) {
  const schoolId = schoolOf(req);
  const userId = authOf(req).userId;
  const [waiting] = await tx`select 1 from approval_requests where kind = ${kind} and target_id = ${targetId} and status = 'pending'`;
  if (waiting) throw conflict('This is already waiting for an administrator.');
  await tx`insert into approval_requests (school_id, kind, target_id, payload, summary, requested_by)
    values (${schoolId}, ${kind}, ${targetId}, ${tx.json(payload as any)}, ${summary}, ${userId})`;
  await audit(tx, req, { schoolId, userId, action: `${kind}.requested`, entity: 'approval', entityId: targetId, meta: payload });
  const admins = await tx<{ id: string }[]>`select u.id from users u join roles r on r.id = u.role_id where u.status = 'active' and 'settings.write' = any(r.permissions)`;
  await enqueue(tx, schoolId, 'notify', { userIds: admins.map((a) => a.id), kind: 'approval', title: 'Waiting for your approval', body: summary, link: '/accounts?tab=approvals' });
}

export async function decide(tx: Tx, req: FastifyRequest, id: string, approve: boolean, note: string) {
  const schoolId = schoolOf(req);
  const userId = authOf(req).userId;
  const [r] = await tx<any[]>`select * from approval_requests where id = ${id} for update`;
  if (!r) throw notFound('Request');
  if (r.status !== 'pending') throw conflict('This request has already been decided.');
  if (approve) {
    if (r.kind === 'discount') {
      await setDiscount(tx, schoolId, r.targetId, r.payload.amountPaise);
      await audit(tx, req, { schoolId, userId, action: 'invoice.discounted', entity: 'invoice', entityId: r.targetId, meta: { ...r.payload, approvedRequestBy: r.requestedBy } });
    } else {
      const done = await reversePayment(tx, schoolId, { ...(r.payload as Omit<ReversalInput, 'paymentId' | 'userId'>), paymentId: r.targetId, userId });
      await audit(tx, req, { schoolId, userId, action: 'payment.reversed', entity: 'payment', entityId: r.targetId, meta: { ...r.payload, receiptNo: done.receiptNo, amountPaise: done.amountPaise, approvedRequestBy: r.requestedBy } });
    }
  } else {
    await audit(tx, req, { schoolId, userId, action: `${r.kind}.rejected`, entity: 'approval', entityId: r.targetId, meta: { note } });
  }
  await tx`update approval_requests set status = ${approve ? 'approved' : 'rejected'}, decided_by = ${userId}, decided_at = now(), note = ${note || null} where id = ${id}`;
  if (r.requestedBy) {
    await enqueue(tx, schoolId, 'notify', { userIds: [r.requestedBy], kind: 'approval', title: `${approve ? 'Approved' : 'Not approved'}`, body: `${r.summary}${note ? ` · ${note}` : ''}`, link: '/accounts?tab=approvals' });
  }
}

/** The cash one person should be holding for a day: received, less refunded and spent in cash. */
export async function cashExpected(tx: Tx, userId: string, date: string, tz: string) {
  const [r] = await tx<{ paise: number }[]>`
    select (
      coalesce((select sum(amount_paise) from (
        select amount_paise, paid_at from payments where received_by = ${userId} and method = 'cash'
        union all select amount_paise, paid_at from payment_reversals where received_by = ${userId} and method = 'cash') x
        where (x.paid_at at time zone ${tz})::date = ${date}), 0)
      - coalesce((select sum(amount_paise) from payment_reversals where reversed_by = ${userId} and reversed_on = ${date}
          and coalesce(refund_method, method) = 'cash'), 0)
      + coalesce((select sum(case kind when 'income' then amount_paise else -amount_paise end) from account_entries
          where created_by = ${userId} and entry_date = ${date} and method = 'cash' and cancelled_at is null), 0)
    )::bigint as paise`;
  return r!.paise;
}

export const rupeeText = formatINR;

/** Yesterday's money, emailed to the school's administrators each morning when switched on. */
export async function dailySummary(tx: Tx, schoolId: string, today: string) {
  const s = await getSettings(tx, schoolId, ['reports.daily_summary_email', 'school.timezone']);
  if (!s['reports.daily_summary_email']) return false;
  const tz = s['school.timezone'] as string;
  const day = addDays(today, -1);
  const [t] = await tx<{ received: number; count: number; reversed: number; spent: number; discounts: number; overdue: number }[]>`
    select
      coalesce((select sum(amount_paise) from payments where (paid_at at time zone ${tz})::date = ${day}), 0)::bigint as received,
      (select count(*)::int from payments where (paid_at at time zone ${tz})::date = ${day}) as count,
      coalesce((select sum(amount_paise) from payment_reversals where reversed_on = ${day}), 0)::bigint as reversed,
      coalesce((select sum(amount_paise) from account_entries where kind = 'expense' and entry_date = ${day} and cancelled_at is null), 0)::bigint as spent,
      (select count(*)::int from audit_log where school_id = ${schoolId} and action = 'invoice.discounted' and user_id is not null and (created_at at time zone ${tz})::date = ${day}) as discounts,
      coalesce((select sum(subtotal_paise + late_fee_paise - discount_paise - paid_paise) from invoices where status = 'overdue'), 0)::bigint as overdue`;
  const [school] = await tx<{ name: string }[]>`select name from schools where id = ${schoolId}`;
  const admins = await tx<{ email: string }[]>`select u.email from users u join roles r on r.id = u.role_id
    where u.status = 'active' and u.email is not null and 'settings.write' = any(r.permissions)`;
  const text = [
    `${school!.name}: ${day}`, '',
    `Fees received: ${formatINR(t!.received)} (${t!.count} payments)`,
    `Payments reversed: ${formatINR(t!.reversed)}`,
    `Expenses entered: ${formatINR(t!.spent)}`,
    `Concessions given by staff: ${t!.discounts}`,
    `Overdue fees now: ${formatINR(t!.overdue)}`,
  ].join('\n');
  for (const a of admins) await enqueue(tx, schoolId, 'mail', { to: a.email, subject: `Daily summary ${day}`, text });
  return admins.length > 0;
}

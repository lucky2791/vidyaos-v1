import type { Config } from '../config.js';
import type { Db, Tx } from '../core/db.js';
import { subscriptionState } from '../core/subscription.js';
import { notifyUsers } from './notify.js';

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * Reminds the people who can pay, in the app: 7 days and 1 day before the plan
 * ends, the day after, and when the school becomes read-only. Call once a day.
 */
export async function planReminder(tx: Tx, config: Config, schoolId: string, today: string) {
  const [school] = await tx<{ paidUntil: string | null }[]>`select paid_until from schools where id = ${schoolId}`;
  const s = subscriptionState(school?.paidUntil ?? null, today, config.SUBSCRIPTION_GRACE_DAYS);
  if (!s.paidUntil) return false;
  const left = days(today, s.paidUntil);
  const title = left === 7 ? 'Your VidyaOS plan ends in 7 days' : left === 1 ? 'Your VidyaOS plan ends tomorrow'
    : left === -1 ? 'Your VidyaOS plan has ended' : today === s.readOnlyFrom ? 'VidyaOS is now read-only' : null;
  if (!title) return false;
  const people = await tx<{ id: string }[]>`select u.id from users u join roles r on r.id = u.role_id where u.status = 'active' and 'settings.write' = any(r.permissions)`;
  await notifyUsers(tx, config, schoolId, {
    userIds: people.map((p) => p.id), kind: 'plan', title,
    body: left >= 0 ? `Paid until ${s.paidUntil}. Renew under Plan & billing.` : `Renew under Plan & billing. Read-only from ${s.readOnlyFrom}.`,
    link: '/subscription',
  });
  return true;
}

/** Removes what is no longer needed. The audit log is never touched. */
export async function cleanUp(db: Db) {
  return db.system(async (tx) => {
    const otp = await tx`delete from otp_codes where created_at < now() - interval '7 days'`;
    const sessions = await tx`delete from refresh_tokens where expires_at < now() - interval '30 days'`;
    const jobs = await tx`delete from outbox where status = 'done' and done_at < now() - interval '30 days'`;
    return { otpCodes: otp.count, sessions: sessions.count, jobs: jobs.count };
  });
}

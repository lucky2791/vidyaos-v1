import type { Config } from '../config.js';
import type { Db, Tx } from '../core/db.js';
import { subscriptionState } from '../core/subscription.js';
import { notifyUsers } from './notify.js';
import { and, arrayContains, eq, lt, sql } from 'drizzle-orm';
import { orm } from '../core/orm.js';
import { otpCodes, outbox, refreshTokens, roles, schools, users } from '../db/schema.js';

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * Reminds the people who can pay, in the app: 7 days and 1 day before the plan
 * ends, the day after, and when the school becomes read-only. Call once a day.
 */
export async function planReminder(tx: Tx, config: Config, schoolId: string, today: string) {
  const q = orm(tx);
  const [school] = await q.select({ paidUntil: schools.paidUntil }).from(schools).where(eq(schools.id, schoolId));
  const s = subscriptionState(school?.paidUntil ?? null, today, config.SUBSCRIPTION_GRACE_DAYS);
  if (!s.paidUntil) return false;
  const left = days(today, s.paidUntil);
  const title = left === 7 ? 'Your VidyaOS plan ends in 7 days' : left === 1 ? 'Your VidyaOS plan ends tomorrow'
    : left === -1 ? 'Your VidyaOS plan has ended' : today === s.readOnlyFrom ? 'VidyaOS is now read-only' : null;
  if (!title) return false;
  const people = await q.select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.status, 'active'), arrayContains(roles.permissions, ['settings.write'])));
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
    const q = orm(tx);
    const otp = await q.delete(otpCodes).where(lt(otpCodes.createdAt, sql`now() - interval '7 days'`));
    const sessions = await q.delete(refreshTokens).where(lt(refreshTokens.expiresAt, sql`now() - interval '30 days'`));
    const jobs = await q.delete(outbox).where(and(eq(outbox.status, 'done'), lt(outbox.doneAt, sql`now() - interval '30 days'`)));
    return { otpCodes: otp.count, sessions: sessions.count, jobs: jobs.count };
  });
}

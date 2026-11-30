import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Tx } from '../core/db.js';
import { orm, report } from '../core/orm.js';
import { schools, users } from '../db/schema.js';
import { enqueue } from '../core/util.js';
import type { Runtime } from '../modules/integrations/integrations.service.js';
import { PARENT_SMS, type ParentSmsKind } from '../modules/integrations/fields.js';
import { getSetting } from '../modules/settings/settings.service.js';
import { sendSms } from './sms.js';

/** DLT allows 30 characters in one variable; a web address is sent whole. */
const fit = (name: string, value: string) => (name === 'link' ? value : value.slice(0, 30));
/** The rupee sign would turn the whole message into the costlier Unicode kind. */
export const rupees = (paise: number) => `Rs.${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Queues one SMS for each of these parents, if the school has switched this kind
 * on. One job per number, so a failure never sends the others a second time.
 */
export async function queueParentSms(tx: Tx, schoolId: string, kind: ParentSmsKind, userIds: string[], vars: Record<string, string>) {
  if (!userIds.length || !(await getSetting(tx, schoolId, PARENT_SMS[kind].setting))) return 0;
  const q = orm(tx);
  const [school] = await q.select({ name: schools.name }).from(schools).where(eq(schools.id, schoolId));
  const people = await q.selectDistinct({ phone: users.phone }).from(users)
    .where(and(inArray(users.id, [...new Set(userIds)]), isNotNull(users.phone), eq(users.status, 'active')));
  for (const { phone } of people) await enqueue(tx, schoolId, 'sms.parent', { phone, kind, vars: { ...vars, school: school!.name } });
  return people.length;
}

/** The approved wording with its blanks filled in order, or null when this kind is not set up. */
export function renderParentSms(rc: Runtime, kind: ParentSmsKind, vars: Record<string, string>) {
  const def = PARENT_SMS[kind];
  const values = def.vars.map((name) => fit(name, vars[name] ?? ''));
  // Fast2SMS holds the wording itself and takes only the template's number.
  const ready = rc.SMS_PROVIDER === 'log' ? true : rc.SMS_PROVIDER === 'fast2sms' ? !!rc.keys[`sms.${kind}_id`] : !!rc.keys[`sms.${kind}_text`];
  if (!ready) return null;
  let i = 0;
  const text = (rc.keys[`sms.${kind}_text`] ?? def.draft).replace(/\{#var#\}/g, () => values[i++] ?? '');
  return { text, vars: Object.fromEntries(def.vars.map((name, n) => [name, values[n]!])) };
}

/** Sends one queued message and counts it against the school for the month. */
export async function sendParentSms(tx: Tx, rc: Runtime, log: (msg: string) => void, schoolId: string, job: { phone: string; kind: ParentSmsKind; vars: Record<string, string> }) {
  const message = renderParentSms(rc, job.kind, { link: rc.PUBLIC_APP_URL ?? '', ...job.vars });
  if (!message) {
    log(`[sms:${job.kind}] not sent: no approved template is set up on the Integrations screen`);
    return;
  }
  await sendSms(rc, log, job.phone, message.text, job.kind, message.vars);
  await report(tx, sql`select next_number(${schoolId}, ${`sms:${new Date().toISOString().slice(0, 7)}`})`);
}

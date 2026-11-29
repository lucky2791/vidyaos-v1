import * as webpush from 'web-push';
import type { Config } from '../config.js';
import type { Tx } from '../core/db.js';
import { getSetting } from '../modules/settings/settings.service.js';

export interface NotifyInput {
  userIds: string[];
  kind: string;
  title: string;
  body: string;
  link?: string;
}

/** The keys can be changed while the server runs, so they are applied before every send. */
function ensureVapid(config: Config) {
  if (!config.VAPID_PUBLIC_KEY || !config.VAPID_PRIVATE_KEY) return false;
  try {
    webpush.setVapidDetails(config.VAPID_SUBJECT, config.VAPID_PUBLIC_KEY, config.VAPID_PRIVATE_KEY);
    return true;
  } catch {
    return false; // unusable keys: in-app notifications still work
  }
}

/**
 * Creates in-app notifications and sends web push to every device of the users.
 * Expired subscriptions (404/410 from the push service) are removed.
 */
export async function notifyUsers(tx: Tx, config: Config, schoolId: string, n: NotifyInput) {
  const userIds = [...new Set(n.userIds)];
  if (!userIds.length) return { notified: 0, pushed: 0 };
  await tx`insert into notifications ${tx(userIds.map((u) => ({
    school_id: schoolId, user_id: u, kind: n.kind, title: n.title, body: n.body, link: n.link ?? null,
  })) as any)}`;

  if (!(await getSetting(tx, schoolId, 'notifications.push_enabled')) || !ensureVapid(config)) return { notified: userIds.length, pushed: 0 };

  const subs = await tx<{ id: string; endpoint: string; p256dh: string; auth: string }[]>`
    select id, endpoint, p256dh, auth from push_subscriptions where user_id in ${tx(userIds)}`;
  const payload = JSON.stringify({ title: n.title, body: n.body, url: n.link ?? '/', tag: n.kind });
  let pushed = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400 });
      pushed++;
    } catch (err: any) {
      if (err?.statusCode === 404 || err?.statusCode === 410) await tx`delete from push_subscriptions where id = ${s.id}`;
    }
  }));
  return { notified: userIds.length, pushed };
}

/** Guardian user ids of the given students. */
export async function guardiansOf(tx: Tx, studentIds: string[]) {
  if (!studentIds.length) return [];
  return tx<{ userId: string; studentId: string; firstName: string }[]>`
    select g.user_id, g.student_id, st.first_name from guardians g join students st on st.id = g.student_id where g.student_id in ${tx(studentIds)}`;
}

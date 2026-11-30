import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, schoolOf, withTenant } from '../../core/context.js';
import { AppError } from '../../core/errors.js';
import { enqueue, offsetOf, pageQuery } from '../../core/util.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { notifications, pushSubscriptions } from '../../db/schema.js';

export const notificationsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  app.addHook('onRequest', app.authenticate);

  app.get('/notifications', {
    schema: { tags: ['Notifications'], summary: 'My in-app notifications', querystring: pageQuery },
  }, async (req) => withTenant(req, async (tx) => {
    const me = authOf(req).userId;
    const { page, pageSize } = req.query;
    const q = orm(tx);
    const mine = eq(notifications.userId, me);
    const unread = await q.$count(notifications, and(mine, isNull(notifications.readAt)));
    const total = await q.$count(notifications, mine);
    const items = await q.select({
      id: notifications.id, kind: notifications.kind, title: notifications.title, body: notifications.body,
      link: notifications.link, readAt: notifications.readAt, createdAt: notifications.createdAt,
    }).from(notifications).where(mine).orderBy(desc(notifications.createdAt)).limit(pageSize).offset(offsetOf(req.query));
    return { items, unread, total, page, pageSize };
  }));

  app.post('/notifications/:id/read', { schema: { tags: ['Notifications'], summary: 'Mark one read', params: z.object({ id: z.string().uuid() }) } },
    async (req) => withTenant(req, async (tx) => {
      await orm(tx).update(notifications).set({ readAt: sql`now()` })
        .where(and(eq(notifications.id, req.params.id), eq(notifications.userId, authOf(req).userId), isNull(notifications.readAt)));
      return { ok: true };
    }));

  app.post('/notifications/read-all', { schema: { tags: ['Notifications'], summary: 'Mark all read' } },
    async (req) => withTenant(req, async (tx) => {
      const r = await orm(tx).update(notifications).set({ readAt: sql`now()` })
        .where(and(eq(notifications.userId, authOf(req).userId), isNull(notifications.readAt)));
      return { ok: true, updated: r.count };
    }));

  // ── Web push ──────────────────────────────────────────────────────────
  app.get('/push/vapid-key', { schema: { tags: ['Push'], summary: 'Public VAPID key for PushManager.subscribe' } }, async () => {
    const { VAPID_PUBLIC_KEY: publicKey } = await runtimeConfig(db, config);
    if (!publicKey) throw new AppError(503, 'PUSH_NOT_CONFIGURED', 'Push notifications are not configured on this server.');
    return { publicKey };
  });

  app.post('/push/subscribe', {
    schema: {
      tags: ['Push'], summary: 'Save this device\'s push subscription',
      body: z.object({ endpoint: z.string().url(), keys: z.object({ p256dh: z.string(), auth: z.string() }) }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      const device = { userId: authOf(req).userId, p256dh: req.body.keys.p256dh, auth: req.body.keys.auth };
      await orm(tx).insert(pushSubscriptions)
        .values({ schoolId, endpoint: req.body.endpoint, userAgent: req.headers['user-agent']?.slice(0, 300) ?? null, ...device })
        .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: device });
      return { ok: true };
    });
  });

  app.post('/push/unsubscribe', {
    schema: { tags: ['Push'], summary: 'Remove this device\'s push subscription', body: z.object({ endpoint: z.string().url() }) },
  }, async (req) => withTenant(req, async (tx) => {
    await orm(tx).delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, req.body.endpoint), eq(pushSubscriptions.userId, authOf(req).userId)));
    return { ok: true };
  }));

  app.post('/push/test', { schema: { tags: ['Push'], summary: 'Send a test notification to my devices' } }, async (req) => {
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      await enqueue(tx, schoolId, 'notify', {
        userIds: [authOf(req).userId], kind: 'test', title: 'Notifications are working', body: 'You will get school updates on this device.', link: '/',
      });
      return { ok: true };
    });
  });
};

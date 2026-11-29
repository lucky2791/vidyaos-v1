import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, schoolOf, withTenant } from '../../core/context.js';
import { AppError } from '../../core/errors.js';
import { enqueue, offsetOf, pageQuery } from '../../core/util.js';
import { runtimeConfig } from '../integrations/integrations.service.js';

export const notificationsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  app.addHook('onRequest', app.authenticate);

  app.get('/notifications', {
    schema: { tags: ['Notifications'], summary: 'My in-app notifications', querystring: pageQuery },
  }, async (req) => withTenant(req, async (tx) => {
    const me = authOf(req).userId;
    const q = req.query;
    const [{ unread }] = await tx<{ unread: number }[]>`select count(*)::int as unread from notifications where user_id = ${me} and read_at is null`;
    const [{ total }] = await tx<{ total: number }[]>`select count(*)::int as total from notifications where user_id = ${me}`;
    const items = await tx`select id, kind, title, body, link, read_at, created_at from notifications where user_id = ${me}
      order by created_at desc limit ${q.pageSize} offset ${offsetOf(q)}`;
    return { items, unread, total, page: q.page, pageSize: q.pageSize };
  }));

  app.post('/notifications/:id/read', { schema: { tags: ['Notifications'], summary: 'Mark one read', params: z.object({ id: z.string().uuid() }) } },
    async (req) => withTenant(req, async (tx) => {
      await tx`update notifications set read_at = now() where id = ${req.params.id} and user_id = ${authOf(req).userId} and read_at is null`;
      return { ok: true };
    }));

  app.post('/notifications/read-all', { schema: { tags: ['Notifications'], summary: 'Mark all read' } },
    async (req) => withTenant(req, async (tx) => {
      const r = await tx`update notifications set read_at = now() where user_id = ${authOf(req).userId} and read_at is null`;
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
      await tx`
        insert into push_subscriptions (school_id, user_id, endpoint, p256dh, auth, user_agent)
        values (${schoolId}, ${authOf(req).userId}, ${req.body.endpoint}, ${req.body.keys.p256dh}, ${req.body.keys.auth}, ${req.headers['user-agent']?.slice(0, 300) ?? null})
        on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`;
      return { ok: true };
    });
  });

  app.post('/push/unsubscribe', {
    schema: { tags: ['Push'], summary: 'Remove this device\'s push subscription', body: z.object({ endpoint: z.string().url() }) },
  }, async (req) => withTenant(req, async (tx) => {
    await tx`delete from push_subscriptions where endpoint = ${req.body.endpoint} and user_id = ${authOf(req).userId}`;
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

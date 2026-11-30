import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { orm } from '../../core/orm.js';
import { audit } from '../../core/util.js';
import { settings } from '../../db/schema.js';
import { listSettings, saveSettings } from './settings.service.js';

export const settingsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Settings'];

  app.get('/settings', {
    preHandler: requirePerm('settings.read'),
    schema: { tags, summary: 'All settings with definitions, current values and defaults' },
  }, async (req) => withTenant(req, (tx) => listSettings(tx, schoolOf(req))));

  app.put('/settings', {
    preHandler: requirePerm('settings.write'),
    schema: {
      tags, summary: 'Save one or more settings (validated against the registry)',
      body: z.object({ values: z.record(z.string(), z.unknown()) }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      const saved = await saveSettings(tx, schoolId, authOf(req).userId, req.body.values);
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'settings.updated', entity: 'settings', meta: { keys: saved } });
      return { saved, settings: await listSettings(tx, schoolId) };
    });
  });

  app.delete('/settings/:key', {
    preHandler: requirePerm('settings.write'),
    schema: { tags, summary: 'Reset a setting to its default', params: z.object({ key: z.string() }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      await orm(tx).delete(settings).where(and(eq(settings.schoolId, schoolId), eq(settings.key, req.params.key)));
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'settings.reset', entity: 'settings', entityId: req.params.key });
      return { ok: true };
    });
  });
};

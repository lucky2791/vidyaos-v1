import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { AppError } from '../../core/errors.js';
import { audit, todayIn } from '../../core/util.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { draftCircular } from './ai.service.js';

const month = () => todayIn('Asia/Kolkata').slice(0, 7);

export const aiRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  app.addHook('onRequest', app.authenticate);
  const tags = ['AI'];
  const writer = requirePerm('circulars.write');

  app.get('/ai/status', { preHandler: writer, schema: { tags, summary: 'Is AI set up, and how many requests are left this month' } }, async (req) => {
    schoolOf(req);
    const rc = await runtimeConfig(db, config);
    const used = await withTenant(req, async (tx) => (await tx<{ requests: number }[]>`select requests from ai_usage where month = ${month()}`)[0]?.requests ?? 0);
    const enabled = !!rc.AI_API_KEY && rc.AI_MONTHLY_LIMIT > 0;
    return { enabled, remaining: enabled ? Math.max(0, rc.AI_MONTHLY_LIMIT - used) : 0 };
  });

  app.post('/ai/circular-draft', {
    preHandler: writer,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { tags, summary: 'Draft a circular (a person must check it before publishing)', body: z.object({ instruction: z.string().trim().min(5).max(800), language: z.enum(['english', 'hindi', 'both']).default('english') }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const userId = authOf(req).userId;
    const rc = await runtimeConfig(db, config);
    if (!rc.AI_API_KEY || rc.AI_MONTHLY_LIMIT <= 0) throw new AppError(503, 'AI_NOT_CONFIGURED', 'AI is not set up on this platform.');
    const period = month();

    // Take one request from the month's allowance before calling, so parallel requests cannot exceed it.
    const { used, schoolName } = await withTenant(req, async (tx) => {
      const [row] = await tx<{ requests: number }[]>`
        insert into ai_usage (school_id, month, requests) values (${schoolId}, ${period}, 1)
        on conflict (school_id, month) do update set requests = ai_usage.requests + 1 where ai_usage.requests < ${rc.AI_MONTHLY_LIMIT}
        returning requests`;
      if (!row) throw new AppError(429, 'AI_LIMIT', 'This month\'s AI limit for the school is used up.');
      const [school] = await tx<{ name: string }[]>`select name from schools where id = ${schoolId}`;
      return { used: row.requests, schoolName: school.name };
    });

    try {
      const draft = await draftCircular(rc, { schoolName, instruction: req.body.instruction, language: req.body.language });
      await withTenant(req, async (tx) => audit(tx, req, { schoolId, userId, action: 'ai.circular_drafted', entity: 'circular', meta: { model: rc.AI_MODEL } }));
      return { ...draft, remaining: Math.max(0, rc.AI_MONTHLY_LIMIT - used) };
    } catch (err) {
      // A failed request does not count.
      await withTenant(req, async (tx) => tx`update ai_usage set requests = greatest(0, requests - 1) where school_id = ${schoolId} and month = ${period}`);
      throw err;
    }
  });
};

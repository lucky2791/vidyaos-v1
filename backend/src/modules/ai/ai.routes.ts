import { and, eq, lt, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { AppError } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { audit, todayIn } from '../../core/util.js';
import { aiUsage, schools } from '../../db/schema.js';
import { runtimeConfig, type Runtime } from '../integrations/integrations.service.js';
import { getSettings } from '../settings/settings.service.js';
import { answerQuestion, draftCircular } from './ai.service.js';
import { schoolSummary } from './summary.js';

const month = () => todayIn('Asia/Kolkata').slice(0, 7);

export const aiRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  app.addHook('onRequest', app.authenticate);
  const tags = ['AI'];
  const writer = requirePerm('circulars.write');
  const asker = requirePerm('reports.read');

  app.get('/ai/status', { preHandler: requirePerm('circulars.write', 'reports.read'), schema: { tags, summary: 'Is AI set up, and how many requests are left this month' } }, async (req) => {
    schoolOf(req);
    const rc = await runtimeConfig(db, config);
    const used = await withTenant(req, async (tx) => (await orm(tx).select({ requests: aiUsage.requests }).from(aiUsage).where(eq(aiUsage.month, month())))[0]?.requests ?? 0);
    const enabled = !!rc.AI_API_KEY && rc.AI_MONTHLY_LIMIT > 0;
    return { enabled, remaining: enabled ? Math.max(0, rc.AI_MONTHLY_LIMIT - used) : 0 };
  });

  /** Takes one request from the month's allowance, runs the call, and gives it back if the call fails. */
  async function useAllowance<T extends object>(req: FastifyRequest, action: string, run: (rc: Runtime) => Promise<T>) {
    const schoolId = schoolOf(req);
    const userId = authOf(req).userId;
    const rc = await runtimeConfig(db, config);
    if (!rc.AI_API_KEY || rc.AI_MONTHLY_LIMIT <= 0) throw new AppError(503, 'AI_NOT_CONFIGURED', 'AI is not set up on this platform.');
    const period = month();

    // Taken before calling, so parallel requests cannot exceed the limit.
    const used = await withTenant(req, async (tx) => {
      const [row] = await orm(tx).insert(aiUsage).values({ schoolId, month: period, requests: 1 })
        .onConflictDoUpdate({ target: [aiUsage.schoolId, aiUsage.month], set: { requests: sql`${aiUsage.requests} + 1` }, setWhere: lt(aiUsage.requests, rc.AI_MONTHLY_LIMIT) })
        .returning({ requests: aiUsage.requests });
      if (!row) throw new AppError(429, 'AI_LIMIT', 'This month\'s AI limit for the school is used up.');
      return row.requests;
    });

    try {
      const result = await run(rc);
      await withTenant(req, async (tx) => audit(tx, req, { schoolId, userId, action, entity: 'ai', meta: { model: rc.AI_MODEL } }));
      return { ...result, remaining: Math.max(0, rc.AI_MONTHLY_LIMIT - used) };
    } catch (err) {
      await withTenant(req, async (tx) => orm(tx).update(aiUsage).set({ requests: sql`greatest(0, ${aiUsage.requests} - 1)` })
        .where(and(eq(aiUsage.schoolId, schoolId), eq(aiUsage.month, period))));
      throw err;
    }
  }

  app.post('/ai/circular-draft', {
    preHandler: writer,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { tags, summary: 'Draft a circular (a person must check it before publishing)', body: z.object({ instruction: z.string().trim().min(5).max(800), language: z.enum(['english', 'hindi', 'both']).default('english') }) },
  }, async (req) => useAllowance(req, 'ai.circular_drafted', async (rc) => {
    const [school] = await withTenant(req, async (tx) => orm(tx).select({ name: schools.name }).from(schools).where(eq(schools.id, schoolOf(req))));
    return draftCircular(rc, { schoolName: school!.name, instruction: req.body.instruction, language: req.body.language });
  }));

  app.post('/ai/ask', {
    preHandler: asker,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { tags, summary: 'Ask Vidya about the school (only class-wise totals are sent to the AI)', body: z.object({ question: z.string().trim().min(5).max(500) }) },
  }, async (req) => useAllowance(req, 'ai.asked', async (rc) => {
    // Read the figures first, then call the AI outside the database transaction.
    const summary = await withTenant(req, async (tx) => {
      const s = await getSettings(tx, schoolOf(req), ['school.timezone']);
      return schoolSummary(tx, authOf(req), todayIn(s['school.timezone']));
    });
    return { answer: await answerQuestion(rc, { question: req.body.question, summary }) };
  }));
};

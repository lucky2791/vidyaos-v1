import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePlatform } from '../../core/context.js';
import { notFound } from '../../core/errors.js';
import { audit } from '../../core/util.js';
import { desc, eq, sql } from 'drizzle-orm';
import { orm, report } from '../../core/orm.js';
import { demoLeads } from '../../db/schema.js';

/** The public website seen from the platform: enquiries, where they came from, and its health checks. */
async function readReport<T>(dir: string | undefined, name: string): Promise<T | null> {
  if (!dir) return null;
  try { return JSON.parse(await readFile(path.join(dir, name), 'utf8')) as T; } catch { return null; }
}

interface Audit { summary: Record<string, unknown>; issues: { severity: string; page: string; rule: string }[] }

export const websiteRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requirePlatform);
  const tags = ['Website (platform)'];
  const id = z.object({ id: z.string().uuid() });

  app.get('/platform/website', { schema: { tags, summary: 'Enquiries by source over 30 days, and the latest website checks' } }, async () => {
    const data = await db.system(async (tx) => {
      const sources = await report<{ source: string; leads: number; signups: number }>(tx, sql`
        with l as (
          select coalesce(nullif(utm_source, ''), nullif(referrer, ''), 'direct') as source, count(*)::int as n
          from demo_leads where created_at > now() - interval '30 days' group by 1),
        s as (
          select coalesce(nullif(utm->>'utm_source', ''), nullif(utm->>'utmSource', ''), 'direct') as source, count(*)::int as n
          from signup_orders where status = 'provisioned' and created_at > now() - interval '30 days' group by 1)
        select coalesce(l.source, s.source) as source, coalesce(l.n, 0) as leads, coalesce(s.n, 0) as signups
        from l full join s on s.source = l.source order by 2 desc, 3 desc, 1`);
      const [totals] = await orm(tx).select({
        leads30d: sql<number>`count(*) filter (where ${demoLeads.createdAt} > now() - interval '30 days')::int`,
        waiting: sql<number>`count(*) filter (where ${demoLeads.status} = 'new')::int`,
        qualified: sql<number>`count(*) filter (where ${demoLeads.status} = 'qualified')::int`,
        won: sql<number>`count(*) filter (where ${demoLeads.status} = 'won')::int`,
      }).from(demoLeads);
      return { sources, totals };
    });
    const [seo, perf] = await Promise.all([
      readReport<Audit>(config.SEO_REPORT_DIR, 'seo-audit.json'),
      readReport<{ checkedAt: string; results: unknown[] }>(config.SEO_REPORT_DIR, 'perf.json'),
    ]);
    // The most common problems first, one line per kind.
    const kinds = new Map<string, { severity: string; rule: string; pages: number; example: string }>();
    for (const i of seo?.issues ?? []) {
      const k = kinds.get(i.rule) ?? { severity: i.severity, rule: i.rule, pages: 0, example: i.page };
      k.pages++;
      kinds.set(i.rule, k);
    }
    return {
      ...data,
      audit: seo ? { summary: seo.summary, issues: [...kinds.values()].sort((a, b) => a.severity.localeCompare(b.severity) || b.pages - a.pages) } : null,
      performance: perf,
    };
  });

  app.get('/platform/leads', { schema: { tags, summary: 'Demo requests, newest first' } },
    async () => db.system((tx) => orm(tx).select().from(demoLeads).orderBy(desc(demoLeads.createdAt)).limit(500)));

  app.patch('/platform/leads/:id', { schema: { tags, summary: 'Mark how far an enquiry got', params: id, body: z.object({ status: z.enum(['new', 'contacted', 'qualified', 'won', 'lost']) }) } },
    async (req) => db.system(async (tx) => {
      const [row] = await orm(tx).update(demoLeads).set({ status: req.body.status, updatedAt: sql`now()` }).where(eq(demoLeads.id, req.params.id))
        .returning({ id: demoLeads.id, status: demoLeads.status });
      if (!row) throw notFound('Enquiry');
      return row;
    }));

  app.delete('/platform/leads/:id', { schema: { tags, summary: 'Delete an enquiry (for example when the person asks)', params: id } },
    async (req) => db.system(async (tx) => {
      const [row] = await orm(tx).delete(demoLeads).where(eq(demoLeads.id, req.params.id)).returning({ id: demoLeads.id });
      if (!row) throw notFound('Enquiry');
      await audit(tx, req, { schoolId: null, userId: authOf(req).userId, action: 'platform.lead_deleted', entity: 'lead', entityId: req.params.id });
      return { ok: true };
    }));
};

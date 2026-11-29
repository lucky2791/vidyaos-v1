import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePlatform } from '../../core/context.js';
import { notFound } from '../../core/errors.js';
import { audit } from '../../core/util.js';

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
      const sources = await tx<{ source: string; leads: number; signups: number }[]>`
        with l as (
          select coalesce(nullif(utm_source, ''), nullif(referrer, ''), 'direct') as source, count(*)::int as n
          from demo_leads where created_at > now() - interval '30 days' group by 1),
        s as (
          select coalesce(nullif(utm->>'utm_source', ''), nullif(utm->>'utmSource', ''), 'direct') as source, count(*)::int as n
          from signup_orders where status = 'provisioned' and created_at > now() - interval '30 days' group by 1)
        select coalesce(l.source, s.source) as source, coalesce(l.n, 0) as leads, coalesce(s.n, 0) as signups
        from l full join s on s.source = l.source order by 2 desc, 3 desc, 1`;
      const [totals] = await tx<{ leads30d: number; waiting: number; qualified: number; won: number }[]>`
        select count(*) filter (where created_at > now() - interval '30 days')::int as leads30d,
          count(*) filter (where status = 'new')::int as waiting,
          count(*) filter (where status = 'qualified')::int as qualified,
          count(*) filter (where status = 'won')::int as won from demo_leads`;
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
    async () => db.system((tx) => tx`select * from demo_leads order by created_at desc limit 500`));

  app.patch('/platform/leads/:id', { schema: { tags, summary: 'Mark how far an enquiry got', params: id, body: z.object({ status: z.enum(['new', 'contacted', 'qualified', 'won', 'lost']) }) } },
    async (req) => db.system(async (tx) => {
      const [row] = await tx`update demo_leads set status = ${req.body.status}, updated_at = now() where id = ${req.params.id} returning id, status`;
      if (!row) throw notFound('Enquiry');
      return row;
    }));

  app.delete('/platform/leads/:id', { schema: { tags, summary: 'Delete an enquiry (for example when the person asks)', params: id } },
    async (req) => db.system(async (tx) => {
      const [row] = await tx`delete from demo_leads where id = ${req.params.id} returning id`;
      if (!row) throw notFound('Enquiry');
      await audit(tx, req, { schoolId: null, userId: authOf(req).userId, action: 'platform.lead_deleted', entity: 'lead', entityId: req.params.id });
      return { ok: true };
    }));
};

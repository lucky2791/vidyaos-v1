import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

/** A demo request from the website. No sign-in; limited per address; nothing is read back. */
const line = (max: number) => z.string().trim().max(max);

const leadBody = z.object({
  name: line(80).min(2), role: z.enum(['Owner', 'Principal', 'Admin', 'Other']), school: line(120).min(3), city: line(80).min(2),
  students: line(30).default(''),
  phone: line(20).regex(/^(\+?91[ -]?)?[6-9]\d{9}$/, 'Enter a 10-digit mobile number'),
  email: z.union([z.literal(''), z.string().trim().email().max(120)]).default(''),
  time: line(30).default(''), message: line(1000).default(''),
  utmSource: line(200).default(''), utmMedium: line(200).default(''), utmCampaign: line(200).default(''), landingPage: line(200).default(''), referrer: line(200).default(''),
});

export const leadsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;

  app.post('/public/leads', {
    config: { rateLimit: { max: config.NODE_ENV === 'test' ? 10_000 : 10, timeWindow: '10 minutes' } },
    schema: { tags: ['Public (website)'], security: [], summary: 'Save a demo request', body: leadBody },
  }, async (req, reply) => {
    const b = req.body;
    await db.system(async (tx) => {
      // A double click or a retry is one request, not two.
      const [again] = await tx`select 1 from demo_leads where phone = ${b.phone} and school = ${b.school} and created_at > now() - interval '10 minutes'`;
      if (again) return;
      await tx`insert into demo_leads (name, role, school, city, students, phone, email, call_time, message, utm_source, utm_medium, utm_campaign, landing_page, referrer)
        values (${b.name}, ${b.role}, ${b.school}, ${b.city}, ${b.students}, ${b.phone}, ${b.email}, ${b.time}, ${b.message},
          ${b.utmSource}, ${b.utmMedium}, ${b.utmCampaign}, ${b.landingPage}, ${b.referrer})`;
    });
    return reply.status(201).send({ ok: true });
  });
};

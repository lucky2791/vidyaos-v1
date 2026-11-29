import { randomInt } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, daysBetween, enqueue, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';

const MAX_PER_DAY = 3;

export const passBody = z.object({
  personName: z.string().trim().min(2).max(80),
  relation: z.string().trim().min(2).max(40),
  phone: z.string().trim().max(20).default(''),
  validOn: isoDate,
});

const todayOf = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);

/** Passes of one student from today on. The caller must already have checked the guardian link. */
export async function studentPasses(tx: Tx, schoolId: string, studentId: string) {
  return tx`select id, person_name, relation, phone, code, valid_on, used_at from pickup_passes
    where student_id = ${studentId} and cancelled_at is null and valid_on >= ${await todayOf(tx, schoolId)}
    order by valid_on, created_at`;
}

/** Creates a pass. The caller must already have checked the guardian link. */
export async function createPass(tx: Tx, a: AuthContext, schoolId: string, studentId: string, b: z.infer<typeof passBody>) {
  const ahead = daysBetween(await todayOf(tx, schoolId), b.validOn);
  if (ahead < 0 || ahead > 7) throw badRequest('A pass can be made for today or the next 7 days.');
  // Lock the student so two requests cannot both pass the daily limit.
  await tx`select 1 from students where id = ${studentId} for update`;
  const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from pickup_passes
    where student_id = ${studentId} and valid_on = ${b.validOn} and cancelled_at is null`;
  if (n >= MAX_PER_DAY) throw conflict(`At most ${MAX_PER_DAY} passes can be made for one day.`);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const [row] = await tx`
      insert into pickup_passes (school_id, student_id, person_name, relation, phone, code, valid_on, created_by)
      values (${schoolId}, ${studentId}, ${b.personName}, ${b.relation}, ${b.phone || null}, ${code}, ${b.validOn}, ${a.userId})
      on conflict (school_id, valid_on, code) do nothing
      returning id, person_name, relation, phone, code, valid_on, used_at`;
    if (row) return row;
  }
  throw conflict('Could not create a code. Please try again.');
}

export const pickupRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  // Parents use the /parent/... pickup endpoints, which check the guardian link.
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Pickup'];
  const verify = requirePerm('pickup.verify');
  const select = (tx: Tx) => tx`
    select p.id, p.person_name, p.relation, p.phone, p.valid_on, p.used_at, u.name as used_by_name, g.name as requested_by_name,
      trim(st.first_name || ' ' || st.last_name) as student_name, c.name || '-' || se.name as section_label
    from pickup_passes p join students st on st.id = p.student_id join sections se on se.id = st.section_id join classes c on c.id = se.class_id
    left join users u on u.id = p.used_by left join users g on g.id = p.created_by`;

  app.get('/pickup/today', { preHandler: verify, schema: { tags, summary: 'Passes valid today' } },
    async (req) => withTenant(req, async (tx) => tx`
      ${select(tx)} where p.valid_on = ${await todayOf(tx, schoolOf(req))} and p.cancelled_at is null
      order by (p.used_at is null) desc, c.grade, se.name, st.first_name`));

  app.get('/pickup/lookup', {
    preHandler: verify,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: { tags, summary: 'Find today\'s pass by its 6-digit code', querystring: z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6 digits') }) },
  }, async (req) => withTenant(req, async (tx) => {
    const [pass] = await tx`${select(tx)} where p.code = ${req.query.code} and p.valid_on = ${await todayOf(tx, schoolOf(req))} and p.cancelled_at is null`;
    if (!pass) throw notFound('Pickup pass for today with this code');
    return pass;
  }));

  app.post('/pickup/:id/confirm', { preHandler: verify, schema: { tags, summary: 'Record that the child was handed over (once)', params: z.object({ id: z.string().uuid() }) } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      const [row] = await tx<{ id: string; studentId: string; personName: string; createdBy: string | null }[]>`
        update pickup_passes set used_at = now(), used_by = ${a.userId}
        where id = ${req.params.id} and used_at is null and cancelled_at is null and valid_on = ${await todayOf(tx, schoolId)}
        returning id, student_id, person_name, created_by`;
      if (!row) throw conflict('This pass has already been used, was cancelled, or is not for today.');
      const guardians = await tx<{ userId: string }[]>`select user_id from guardians where student_id = ${row.studentId}`;
      const [st] = await tx<{ firstName: string }[]>`select first_name from students where id = ${row.studentId}`;
      if (guardians.length) {
        await enqueue(tx, schoolId, 'notify', {
          userIds: guardians.map((g) => g.userId), kind: 'pickup', title: `${st.firstName} was picked up`,
          body: `Handed over to ${row.personName}.`, link: `/pickup?child=${row.studentId}`,
        });
      }
      await audit(tx, req, { schoolId, userId: a.userId, action: 'pickup.confirmed', entity: 'pickup_pass', entityId: row.id });
      return { ok: true };
    }));
};

import { randomInt } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, daysBetween, enqueue, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, asc, desc, eq, gte, isNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { orm } from '../../core/orm.js';
import { classes, guardians, pickupPasses, sections, students, users } from '../../db/schema.js';

const MAX_PER_DAY = 3;

export const passBody = z.object({
  personName: z.string().trim().min(2).max(80),
  relation: z.string().trim().min(2).max(40),
  phone: z.string().trim().max(20).default(''),
  validOn: isoDate,
});

const passColumns = {
  id: pickupPasses.id, personName: pickupPasses.personName, relation: pickupPasses.relation, phone: pickupPasses.phone,
  code: pickupPasses.code, validOn: pickupPasses.validOn, usedAt: pickupPasses.usedAt,
};

const todayOf = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);

/** Passes of one student from today on. The caller must already have checked the guardian link. */
export async function studentPasses(tx: Tx, schoolId: string, studentId: string) {
  return orm(tx).select(passColumns).from(pickupPasses)
    .where(and(eq(pickupPasses.studentId, studentId), isNull(pickupPasses.cancelledAt), gte(pickupPasses.validOn, await todayOf(tx, schoolId))))
    .orderBy(asc(pickupPasses.validOn), asc(pickupPasses.createdAt));
}

/** Creates a pass. The caller must already have checked the guardian link. */
export async function createPass(tx: Tx, a: AuthContext, schoolId: string, studentId: string, b: z.infer<typeof passBody>) {
  const ahead = daysBetween(await todayOf(tx, schoolId), b.validOn);
  if (ahead < 0 || ahead > 7) throw badRequest('A pass can be made for today or the next 7 days.');
  // Lock the student so two requests cannot both pass the daily limit.
  const q = orm(tx);
  await q.select({ id: students.id }).from(students).where(eq(students.id, studentId)).for('update');
  const n = await q.$count(pickupPasses, and(eq(pickupPasses.studentId, studentId), eq(pickupPasses.validOn, b.validOn), isNull(pickupPasses.cancelledAt)));
  if (n >= MAX_PER_DAY) throw conflict(`At most ${MAX_PER_DAY} passes can be made for one day.`);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const [row] = await q.insert(pickupPasses)
      .values({ schoolId, studentId, personName: b.personName, relation: b.relation, phone: b.phone || null, code, validOn: b.validOn, createdBy: a.userId })
      .onConflictDoNothing({ target: [pickupPasses.schoolId, pickupPasses.validOn, pickupPasses.code] })
      .returning(passColumns);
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
  const usedBy = alias(users, 'used_by_user');
  const askedBy = alias(users, 'asked_by_user');
  const passesWhere = (tx: Tx, where: SQL | undefined) => orm(tx).select({
    id: pickupPasses.id, personName: pickupPasses.personName, relation: pickupPasses.relation, phone: pickupPasses.phone,
    validOn: pickupPasses.validOn, usedAt: pickupPasses.usedAt,
    usedByName: sql<string | null>`${usedBy.name}`, requestedByName: sql<string | null>`${askedBy.name}`,
    studentName: sql<string>`trim(${students.firstName} || ' ' || ${students.lastName})`,
    sectionLabel: sql<string>`${classes.name} || '-' || ${sections.name}`,
  }).from(pickupPasses)
    .innerJoin(students, eq(students.id, pickupPasses.studentId))
    .innerJoin(sections, eq(sections.id, students.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .leftJoin(usedBy, eq(usedBy.id, pickupPasses.usedBy))
    .leftJoin(askedBy, eq(askedBy.id, pickupPasses.createdBy))
    .where(where);

  app.get('/pickup/today', { preHandler: verify, schema: { tags, summary: 'Passes valid today' } },
    async (req) => withTenant(req, async (tx) => passesWhere(tx, and(eq(pickupPasses.validOn, await todayOf(tx, schoolOf(req))), isNull(pickupPasses.cancelledAt)))
      .orderBy(desc(sql`${pickupPasses.usedAt} is null`), asc(classes.grade), asc(sections.name), asc(students.firstName))));

  app.get('/pickup/lookup', {
    preHandler: verify,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: { tags, summary: 'Find today\'s pass by its 6-digit code', querystring: z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6 digits') }) },
  }, async (req) => withTenant(req, async (tx) => {
    const [pass] = await passesWhere(tx, and(eq(pickupPasses.code, req.query.code), eq(pickupPasses.validOn, await todayOf(tx, schoolOf(req))), isNull(pickupPasses.cancelledAt)));
    if (!pass) throw notFound('Pickup pass for today with this code');
    return pass;
  }));

  app.post('/pickup/:id/confirm', { preHandler: verify, schema: { tags, summary: 'Record that the child was handed over (once)', params: z.object({ id: z.string().uuid() }) } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      const q = orm(tx);
      const [row] = await q.update(pickupPasses).set({ usedAt: sql`now()`, usedBy: a.userId })
        .where(and(eq(pickupPasses.id, req.params.id), isNull(pickupPasses.usedAt), isNull(pickupPasses.cancelledAt), eq(pickupPasses.validOn, await todayOf(tx, schoolId))))
        .returning({ id: pickupPasses.id, studentId: pickupPasses.studentId, personName: pickupPasses.personName });
      if (!row) throw conflict('This pass has already been used, was cancelled, or is not for today.');
      const parents = await q.select({ userId: guardians.userId }).from(guardians).where(eq(guardians.studentId, row.studentId));
      const [st] = await q.select({ firstName: students.firstName }).from(students).where(eq(students.id, row.studentId));
      if (parents.length) {
        await enqueue(tx, schoolId, 'notify', {
          userIds: parents.map((g) => g.userId), kind: 'pickup', title: `${st!.firstName} was picked up`,
          body: `Handed over to ${row.personName}.`, link: `/pickup?child=${row.studentId}`,
        });
      }
      await audit(tx, req, { schoolId, userId: a.userId, action: 'pickup.confirmed', entity: 'pickup_pass', entityId: row.id });
      return { ok: true };
    }));
};

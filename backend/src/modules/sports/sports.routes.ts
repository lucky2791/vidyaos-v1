import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, enqueue, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { asc, desc, eq, gte, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { achievements, clubAttendance, clubMembers, clubs, fixtures, guardians, houseMembers, housePoints, houses, students } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
const uuid = z.string().uuid();
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #2d5bff');

const todayOf = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);
const nameOf = { firstName: students.firstName, lastName: students.lastName, rollNo: students.rollNo };

export const sportsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Sports'];
  const manage = requirePerm('sports.manage');

  // ── Houses ──────────────────────────────────────────────────────────────────
  app.get('/sports/houses', { preHandler: manage, schema: { tags, summary: 'House leaderboard, highest first' } },
    async (req) => withTenant(req, (tx) => orm(tx).select({
      id: houses.id, name: houses.name, color: houses.color,
      points: sql<number>`coalesce((select sum(p.points) from house_points p where p.house_id = houses.id), 0)::int`,
      members: sql<number>`(select count(*) from house_members m where m.house_id = houses.id)::int`,
    }).from(houses).orderBy(desc(sql`coalesce((select sum(p.points) from house_points p where p.house_id = houses.id), 0)`), asc(houses.name))));

  app.post('/sports/houses', { preHandler: manage, schema: { tags, summary: 'Add a house', body: z.object({ name: z.string().trim().min(2).max(40), color: color.default('#2d5bff') }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        const [dup] = await orm(tx).select({ id: houses.id }).from(houses).where(sql`lower(${houses.name}) = lower(${req.body.name})`);
        if (dup) throw conflict('There is already a house with this name.');
        const [h] = await orm(tx).insert(houses).values({ schoolId, name: req.body.name, color: req.body.color }).returning();
        await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'sports.house_added', entity: 'house', entityId: h!.id });
        return h!;
      });
      return reply.status(201).send(row);
    });

  app.put('/sports/students/:id/house', { preHandler: manage, schema: { tags, summary: 'Put a student in a house', params: id, body: z.object({ houseId: uuid }) } },
    async (req) => withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const q = orm(tx);
      const [st] = await q.select({ id: students.id }).from(students).where(eq(students.id, req.params.id));
      const [h] = await q.select({ id: houses.id }).from(houses).where(eq(houses.id, req.body.houseId));
      if (!st) throw notFound('Student');
      if (!h) throw notFound('House');
      await q.insert(houseMembers).values({ studentId: st.id, schoolId, houseId: h.id })
        .onConflictDoUpdate({ target: houseMembers.studentId, set: { houseId: h.id } });
      return { ok: true };
    }));

  app.get('/sports/students/:id/house', { preHandler: manage, schema: { tags, summary: 'A student\'s house and the points they added', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      const [m] = await q.select({ houseId: houses.id, name: houses.name, color: houses.color }).from(houseMembers)
        .innerJoin(houses, eq(houses.id, houseMembers.houseId)).where(eq(houseMembers.studentId, req.params.id));
      const [p] = await q.select({ total: sql<number>`coalesce(sum(${housePoints.points}), 0)::int` }).from(housePoints).where(eq(housePoints.studentId, req.params.id));
      return { house: m ?? null, pointsAdded: p!.total };
    }));

  app.post('/sports/points', {
    preHandler: manage,
    schema: { tags, summary: 'Award house points for a student', body: z.object({
      studentId: uuid, points: z.number().int().min(1).max(100), reason: z.string().trim().min(2).max(80), event: z.string().trim().max(120).default(''),
    }) },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const q = orm(tx);
      const [m] = await q.select({ houseId: houseMembers.houseId, name: houses.name }).from(houseMembers)
        .innerJoin(houses, eq(houses.id, houseMembers.houseId)).where(eq(houseMembers.studentId, req.body.studentId));
      if (!m) throw badRequest('This student is not in a house yet.');
      const [p] = await q.insert(housePoints).values({
        schoolId, houseId: m.houseId, studentId: req.body.studentId, points: req.body.points, reason: req.body.reason, event: req.body.event, awardedBy: authOf(req).userId,
      }).returning({ id: housePoints.id });
      const [t] = await q.select({ total: sql<number>`sum(${housePoints.points})::int` }).from(housePoints).where(eq(housePoints.houseId, m.houseId));
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'sports.points_awarded', entity: 'house_point', entityId: p!.id, meta: { points: req.body.points } });
      return { id: p!.id, house: m.name, houseTotal: t!.total };
    });
    return reply.status(201).send(row);
  });

  // ── Clubs ───────────────────────────────────────────────────────────────────
  app.get('/sports/clubs', { preHandler: manage, schema: { tags, summary: 'Clubs with member counts' } },
    async (req) => withTenant(req, (tx) => orm(tx).select({
      id: clubs.id, name: clubs.name, venue: clubs.venue, schedule: clubs.schedule,
      members: sql<number>`(select count(*) from club_members m where m.club_id = clubs.id)::int`,
    }).from(clubs).orderBy(asc(clubs.name))));

  app.post('/sports/clubs', { preHandler: manage, schema: { tags, summary: 'Start a club', body: z.object({
    name: z.string().trim().min(2).max(60), venue: z.string().trim().max(60).default(''), schedule: z.string().trim().max(60).default('') }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const [dup] = await orm(tx).select({ id: clubs.id }).from(clubs).where(sql`lower(${clubs.name}) = lower(${req.body.name})`);
      if (dup) throw conflict('There is already a club with this name.');
      const [c] = await orm(tx).insert(clubs).values({ schoolId, ...req.body, coachId: authOf(req).userId }).returning();
      return c!;
    });
    return reply.status(201).send(row);
  });

  app.post('/sports/clubs/:id/members', { preHandler: manage, schema: { tags, summary: 'Add a student to a club', params: id, body: z.object({ studentId: uuid }) } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      const [c] = await q.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, req.params.id));
      const [st] = await q.select({ id: students.id }).from(students).where(eq(students.id, req.body.studentId));
      if (!c) throw notFound('Club');
      if (!st) throw notFound('Student');
      await q.insert(clubMembers).values({ clubId: c.id, studentId: st.id, schoolId: schoolOf(req) }).onConflictDoNothing();
      return { ok: true };
    }));

  app.get('/sports/clubs/:id/attendance', {
    preHandler: manage,
    schema: { tags, summary: 'Members with their mark for a day, and the season percentage', params: id, querystring: z.object({ date: isoDate.optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const q = orm(tx);
    const date = req.query.date ?? (await todayOf(tx, schoolOf(req)));
    const [c] = await q.select({ id: clubs.id, name: clubs.name }).from(clubs).where(eq(clubs.id, req.params.id));
    if (!c) throw notFound('Club');
    const members = await q.select({
      id: students.id, ...nameOf,
      status: sql<string | null>`(select a.status from club_attendance a where a.club_id = ${c.id} and a.student_id = students.id and a.on_date = ${date}::date)`,
    }).from(clubMembers).innerJoin(students, eq(students.id, clubMembers.studentId)).where(eq(clubMembers.clubId, c.id)).orderBy(asc(students.firstName), asc(students.id));
    const [s] = await q.select({ marks: sql<number>`count(*)::int`, present: sql<number>`count(*) filter (where status in ('P', 'L'))::int` })
      .from(clubAttendance).where(eq(clubAttendance.clubId, c.id));
    return { club: c, date, members, seasonPercent: s!.marks ? Math.round((100 * s!.present) / s!.marks) : null };
  }));

  app.put('/sports/clubs/:id/attendance', {
    preHandler: manage,
    schema: { tags, summary: 'Save P / A / L for a day', params: id, body: z.object({
      date: isoDate, marks: z.array(z.object({ studentId: uuid, status: z.enum(['P', 'A', 'L']) })).min(1).max(300) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const schoolId = schoolOf(req);
    const q = orm(tx);
    if (req.body.date > (await todayOf(tx, schoolId))) throw badRequest('Attendance cannot be marked for a future day.');
    const [c] = await q.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, req.params.id));
    if (!c) throw notFound('Club');
    // Only members of this club can be marked.
    const members = new Set((await q.select({ id: clubMembers.studentId }).from(clubMembers).where(eq(clubMembers.clubId, c.id))).map((m) => m.id));
    const marks = req.body.marks.filter((m) => members.has(m.studentId));
    if (marks.length !== req.body.marks.length) throw badRequest('Some students are not members of this club.');
    await q.insert(clubAttendance).values(marks.map((m) => ({ clubId: c.id, studentId: m.studentId, schoolId, onDate: req.body.date, status: m.status })))
      .onConflictDoUpdate({ target: [clubAttendance.clubId, clubAttendance.studentId, clubAttendance.onDate], set: { status: sql`excluded.status` } });
    await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'sports.club_attendance', entity: 'club', entityId: c.id, meta: { date: req.body.date, count: marks.length } });
    return { saved: marks.length, present: marks.filter((m) => m.status !== 'A').length };
  }));

  // ── Fixtures ────────────────────────────────────────────────────────────────
  app.get('/sports/fixtures', {
    preHandler: manage,
    schema: { tags, summary: 'Upcoming fixtures (soonest first) or past results (latest first)', querystring: z.object({ when: z.enum(['upcoming', 'results']).default('upcoming') }) },
  }, async (req) => withTenant(req, async (tx) => {
    const today = await todayOf(tx, schoolOf(req));
    const upcoming = req.query.when === 'upcoming';
    return orm(tx).select().from(fixtures)
      .where(upcoming ? gte(fixtures.onDate, today) : sql`${fixtures.onDate} < ${today}::date`)
      .orderBy(upcoming ? asc(fixtures.onDate) : desc(fixtures.onDate), asc(fixtures.id)).limit(100);
  }));

  app.post('/sports/fixtures', { preHandler: manage, schema: { tags, summary: 'Add a match or event', body: z.object({
    title: z.string().trim().min(2).max(120), kind: z.enum(['match', 'event']).default('match'), onDate: isoDate,
    venue: z.string().trim().max(80).default(''), opponent: z.string().trim().max(80).default('') }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => (await orm(tx).insert(fixtures).values({ schoolId: schoolOf(req), ...req.body }).returning())[0]!);
    return reply.status(201).send(row);
  });

  app.put('/sports/fixtures/:id/result', { preHandler: manage, schema: { tags, summary: 'Record the result', params: id, body: z.object({ result: z.string().trim().min(1).max(120) }) } },
    async (req) => withTenant(req, async (tx) => {
      const [row] = await orm(tx).update(fixtures).set({ result: req.body.result }).where(eq(fixtures.id, req.params.id)).returning();
      if (!row) throw notFound('Fixture');
      return row;
    }));

  // ── Achievements: prizes and positions, in school or outside ──────────────
  const LEVELS = ['school', 'inter_school', 'district', 'state', 'national', 'international'] as const;

  app.post('/sports/achievements', { preHandler: manage, schema: { tags, summary: 'Record a prize or position a student won', body: z.object({
    studentId: uuid, title: z.string().trim().min(2).max(120), level: z.enum(LEVELS).default('school'), position: z.string().trim().max(40).default(''),
    onDate: isoDate.optional(), housePoints: z.number().int().min(0).max(100).default(0) }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      const q = orm(tx);
      const [st] = await q.select({ id: students.id, firstName: students.firstName }).from(students).where(eq(students.id, b.studentId));
      if (!st) throw notFound('Student');
      const today = await todayOf(tx, schoolId);
      const onDate = b.onDate ?? today;
      if (onDate > today) throw badRequest('The date cannot be in the future.');
      let houseTotal: number | null = null;
      if (b.housePoints > 0) {
        const [m] = await q.select({ houseId: houseMembers.houseId }).from(houseMembers).where(eq(houseMembers.studentId, st.id));
        if (!m) throw badRequest('This student is not in a house, so house points cannot be added.');
        await q.insert(housePoints).values({ schoolId, houseId: m.houseId, studentId: st.id, points: b.housePoints, reason: b.title.slice(0, 80), event: b.position, awardedBy: authOf(req).userId });
        const [t] = await q.select({ total: sql<number>`sum(${housePoints.points})::int` }).from(housePoints).where(eq(housePoints.houseId, m.houseId));
        houseTotal = t!.total;
      }
      const [a] = await q.insert(achievements).values({ schoolId, studentId: st.id, title: b.title, level: b.level, position: b.position, onDate, recordedBy: authOf(req).userId }).returning({ id: achievements.id });
      const g = await q.select({ userId: guardians.userId }).from(guardians).where(eq(guardians.studentId, st.id));
      const userIds = g.map((x) => x.userId).filter((u): u is string => !!u);
      if (userIds.length) await enqueue(tx, schoolId, 'notify', { userIds, kind: 'achievement', title: `${st.firstName} has a new achievement`, body: `${b.title}${b.position ? ` · ${b.position}` : ''}`, link: '/activities' });
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'sports.achievement_added', entity: 'achievement', entityId: a!.id });
      return { id: a!.id, houseTotal };
    });
    return reply.status(201).send(row);
  });

  app.get('/sports/achievements', { preHandler: manage, schema: { tags, summary: 'Recent achievements, newest first', querystring: z.object({ studentId: uuid.optional() }) } },
    async (req) => withTenant(req, async (tx) => ({
      items: await orm(tx).select({
        id: achievements.id, title: achievements.title, level: achievements.level, position: achievements.position, onDate: achievements.onDate,
        studentId: students.id, firstName: students.firstName, lastName: students.lastName,
      }).from(achievements).innerJoin(students, eq(students.id, achievements.studentId))
        .where(req.query.studentId ? eq(achievements.studentId, req.query.studentId) : undefined)
        .orderBy(desc(achievements.onDate), asc(achievements.id)).limit(100),
    })));
};

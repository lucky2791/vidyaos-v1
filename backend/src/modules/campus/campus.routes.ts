import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, enqueue, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, asc, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import {
  examIncidents, guardians, healthCamps, healthScreenings, hostelAllocations, hostelApprovedVisitors, hostelRooms, hostelVisits, maintenanceTickets,
  messMenu, messSkips, patrolCheckpoints, patrolScans, students,
} from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
const uuid = z.string().uuid();
const tzOf = async (tx: Tx, schoolId: string) => (await getSettings(tx, schoolId, ['school.timezone']))['school.timezone'];
const todayOf = async (tx: Tx, schoolId: string) => todayIn(await tzOf(tx, schoolId));
const meal = z.enum(['breakfast', 'lunch', 'dinner']);
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Tell a student's guardians something; the caller says what. */
async function tellGuardians(tx: Tx, schoolId: string, studentId: string, kind: string, title: string, body: string) {
  const g = await orm(tx).select({ userId: guardians.userId }).from(guardians).where(eq(guardians.studentId, studentId));
  const userIds = g.map((x) => x.userId).filter((u): u is string => !!u);
  if (userIds.length) await enqueue(tx, schoolId, 'notify', { userIds, kind, title, body, link: '/home' });
}

/** Vision worse than 6/9, or a dental finding, means a letter to the parent. */
const needsReferral = (l: string, r: string, dental: string) => {
  const worse = (v: string) => { const d = Number(v.split('/')[1]); return Number.isFinite(d) && d > 9; };
  return worse(l) || worse(r) || norm(dental) !== 'normal';
};

export const campusRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Campus'];
  const patrol = requirePerm('security.patrol');
  const hostel = requirePerm('hostel.manage');
  const health = requirePerm('health.manage');

  // ── Security patrol ─────────────────────────────────────────────────────────
  app.get('/security/patrol', { preHandler: patrol, schema: { tags, summary: 'Checkpoints and which are scanned in a round', querystring: z.object({ round: z.coerce.number().int().min(1).max(24).default(1) }) } },
    async (req) => withTenant(req, async (tx) => {
      const today = await todayOf(tx, schoolOf(req));
      const cps = await orm(tx).select().from(patrolCheckpoints).orderBy(asc(patrolCheckpoints.sort), asc(patrolCheckpoints.name));
      const scans = await orm(tx).select({ checkpointId: patrolScans.checkpointId, scannedAt: patrolScans.scannedAt }).from(patrolScans).where(and(eq(patrolScans.roundOn, today), eq(patrolScans.roundNo, req.query.round)));
      const at = new Map(scans.map((s) => [s.checkpointId, s.scannedAt]));
      const items = cps.map((c) => ({ id: c.id, name: c.name, scannedAt: at.get(c.id) ?? null }));
      return { round: req.query.round, done: items.filter((i) => i.scannedAt).length, total: items.length, items };
    }));

  app.post('/security/patrol/checkpoints', { preHandler: patrol, schema: { tags, summary: 'Add a checkpoint', body: z.object({ name: z.string().trim().min(2).max(60), sort: z.number().int().min(0).max(999).default(0) }) } },
    async (req, reply) => {
      const row = await withTenant(req, async (tx) => {
        const [dup] = await orm(tx).select({ id: patrolCheckpoints.id }).from(patrolCheckpoints).where(sql`lower(${patrolCheckpoints.name}) = lower(${req.body.name})`);
        if (dup) throw conflict('There is already a checkpoint with this name.');
        return (await orm(tx).insert(patrolCheckpoints).values({ schoolId: schoolOf(req), ...req.body }).returning())[0]!;
      });
      return reply.status(201).send(row);
    });

  app.post('/security/patrol/scan', { preHandler: patrol, schema: { tags, summary: 'Scan a checkpoint in this round', body: z.object({ checkpointId: uuid, round: z.number().int().min(1).max(24).default(1) }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        const [cp] = await orm(tx).select({ id: patrolCheckpoints.id }).from(patrolCheckpoints).where(eq(patrolCheckpoints.id, req.body.checkpointId));
        if (!cp) throw notFound('Checkpoint');
        const [s] = await orm(tx).insert(patrolScans).values({ schoolId, checkpointId: cp.id, roundOn: await todayOf(tx, schoolId), roundNo: req.body.round, scannedBy: authOf(req).userId })
          .onConflictDoNothing().returning({ id: patrolScans.id, scannedAt: patrolScans.scannedAt });
        if (!s) throw conflict('This checkpoint was already scanned in this round.');
        return s;
      });
      return reply.status(201).send(row);
    });

  app.post('/security/patrol/notes', { preHandler: patrol, schema: { tags, summary: 'A note at a checkpoint becomes a maintenance ticket', body: z.object({ checkpointId: uuid, text: z.string().trim().min(3).max(300) }) } },
    async (req, reply) => {
      const row = await withTenant(req, async (tx) => {
        const [cp] = await orm(tx).select({ name: patrolCheckpoints.name }).from(patrolCheckpoints).where(eq(patrolCheckpoints.id, req.body.checkpointId));
        if (!cp) throw notFound('Checkpoint');
        return (await orm(tx).insert(maintenanceTickets).values({ schoolId: schoolOf(req), title: `Note at ${cp.name}`, detail: req.body.text, source: 'patrol', createdBy: authOf(req).userId }).returning())[0]!;
      });
      return reply.status(201).send(row);
    });

  // ── Hostel rooms ────────────────────────────────────────────────────────────
  app.get('/hostel/rooms', { preHandler: hostel, schema: { tags, summary: 'Rooms with who sleeps where, and free beds' } },
    async (req) => withTenant(req, async (tx) => {
      const rooms = await orm(tx).select().from(hostelRooms).orderBy(asc(hostelRooms.name));
      const occ = await orm(tx).select({ roomId: hostelAllocations.roomId, studentId: students.id, firstName: students.firstName, lastName: students.lastName })
        .from(hostelAllocations).innerJoin(students, eq(students.id, hostelAllocations.studentId)).orderBy(asc(students.firstName), asc(students.id));
      const items = rooms.map((r) => { const o = occ.filter((x) => x.roomId === r.id); return { ...r, occupants: o, free: r.beds - o.length }; });
      return { beds: rooms.reduce((s, r) => s + r.beds, 0), occupied: occ.length, free: items.reduce((s, r) => s + r.free, 0), items };
    }));

  app.post('/hostel/rooms', { preHandler: hostel, schema: { tags, summary: 'Add a room', body: z.object({ name: z.string().trim().min(1).max(20), beds: z.number().int().min(1).max(12) }) } },
    async (req, reply) => {
      const row = await withTenant(req, async (tx) => {
        const [dup] = await orm(tx).select({ id: hostelRooms.id }).from(hostelRooms).where(sql`lower(${hostelRooms.name}) = lower(${req.body.name})`);
        if (dup) throw conflict('There is already a room with this name.');
        return (await orm(tx).insert(hostelRooms).values({ schoolId: schoolOf(req), ...req.body }).returning())[0]!;
      });
      return reply.status(201).send(row);
    });

  app.put('/hostel/students/:id/room', { preHandler: hostel, schema: { tags, summary: 'Give a student a bed, or shift them; the parent is told', params: id, body: z.object({ roomId: uuid }) } },
    async (req) => withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const q = orm(tx);
      const [room] = await q.select().from(hostelRooms).where(eq(hostelRooms.id, req.body.roomId)).for('update');
      const [st] = await q.select({ id: students.id, firstName: students.firstName }).from(students).where(eq(students.id, req.params.id));
      if (!room) throw notFound('Room');
      if (!st) throw notFound('Student');
      const [here] = await q.select({ roomId: hostelAllocations.roomId }).from(hostelAllocations).where(eq(hostelAllocations.studentId, st.id));
      if (here?.roomId === room.id) return { ok: true, room: room.name };
      const [n] = await q.select({ n: count() }).from(hostelAllocations).where(eq(hostelAllocations.roomId, room.id));
      if (n!.n >= room.beds) throw conflict(`Room ${room.name} is full.`);
      await q.insert(hostelAllocations).values({ studentId: st.id, schoolId, roomId: room.id }).onConflictDoUpdate({ target: hostelAllocations.studentId, set: { roomId: room.id } });
      await tellGuardians(tx, schoolId, st.id, 'hostel.room', `${st.firstName} is in hostel room ${room.name}`, here ? 'The room was changed by the hostel warden.' : 'A hostel bed has been allotted.');
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'hostel.room_set', entity: 'student', entityId: st.id, meta: { room: room.name } });
      return { ok: true, room: room.name };
    }));

  // ── Mess ────────────────────────────────────────────────────────────────────
  app.get('/hostel/mess', { preHandler: hostel, schema: { tags, summary: 'The day\'s menu and how many to cook for dinner', querystring: z.object({ date: isoDate.optional() }) } },
    async (req) => withTenant(req, async (tx) => {
      const date = req.query.date ?? (await todayOf(tx, schoolOf(req)));
      const menu = await orm(tx).select({ meal: messMenu.meal, items: messMenu.items }).from(messMenu).where(eq(messMenu.onDate, date));
      const [res] = await orm(tx).select({ n: count() }).from(hostelAllocations);
      const skips = await orm(tx).select({ reason: messSkips.reason, n: count() }).from(messSkips).where(and(eq(messSkips.onDate, date), eq(messSkips.meal, 'dinner'))).groupBy(messSkips.reason);
      const n = (r: string) => skips.find((s) => s.reason === r)?.n ?? 0;
      const residents = res!.n;
      return {
        date, menu: (['breakfast', 'lunch', 'dinner'] as const).map((m) => ({ meal: m, items: menu.find((x) => x.meal === m)?.items ?? null })),
        dinner: { residents, skipped: n('skip'), outpass: n('outpass'), sick: n('sick'), toCook: residents - n('skip') - n('outpass') - n('sick') },
      };
    }));

  app.put('/hostel/mess/menu', { preHandler: hostel, schema: { tags, summary: 'Set a meal\'s menu', body: z.object({ date: isoDate, meal, items: z.string().trim().min(2).max(200) }) } },
    async (req) => withTenant(req, async (tx) => {
      await orm(tx).insert(messMenu).values({ schoolId: schoolOf(req), onDate: req.body.date, meal: req.body.meal, items: req.body.items })
        .onConflictDoUpdate({ target: [messMenu.schoolId, messMenu.onDate, messMenu.meal], set: { items: req.body.items } });
      return { ok: true };
    }));

  app.post('/hostel/mess/skips', { preHandler: hostel, schema: { tags, summary: 'A resident will not eat a meal (skipped, out-pass or sick bay)', body: z.object({
    studentId: uuid, date: isoDate, meal: meal.default('dinner'), reason: z.enum(['skip', 'outpass', 'sick']).default('skip') }) } },
  async (req) => withTenant(req, async (tx) => {
    const [res] = await orm(tx).select({ id: hostelAllocations.studentId }).from(hostelAllocations).where(eq(hostelAllocations.studentId, req.body.studentId));
    if (!res) throw badRequest('This student is not a hostel resident.');
    await orm(tx).insert(messSkips).values({ studentId: res.id, schoolId: schoolOf(req), onDate: req.body.date, meal: req.body.meal, reason: req.body.reason })
      .onConflictDoUpdate({ target: [messSkips.studentId, messSkips.onDate, messSkips.meal], set: { reason: req.body.reason } });
    return { ok: true };
  }));

  // ── Visitors ────────────────────────────────────────────────────────────────
  app.post('/hostel/approved-visitors', { preHandler: hostel, schema: { tags, summary: 'Add someone to a student\'s approved visitor list', body: z.object({
    studentId: uuid, name: z.string().trim().min(2).max(80), relation: z.string().trim().min(2).max(40) }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => {
      const [st] = await orm(tx).select({ id: students.id }).from(students).where(eq(students.id, req.body.studentId));
      if (!st) throw notFound('Student');
      return (await orm(tx).insert(hostelApprovedVisitors).values({ schoolId: schoolOf(req), ...req.body }).returning())[0]!;
    });
    return reply.status(201).send(row);
  });

  app.get('/hostel/visits', { preHandler: hostel, schema: { tags, summary: 'Today\'s visitors: who is inside, who was refused', querystring: z.object({ date: isoDate.optional() }) } },
    async (req) => withTenant(req, async (tx) => {
      const tz = await tzOf(tx, schoolOf(req));
      const date = req.query.date ?? todayIn(tz);
      const rows = await orm(tx).select({ id: hostelVisits.id, visitorName: hostelVisits.visitorName, relation: hostelVisits.relation, approved: hostelVisits.approved, decision: hostelVisits.decision, inAt: hostelVisits.inAt, outAt: hostelVisits.outAt, firstName: students.firstName, lastName: students.lastName })
        .from(hostelVisits).innerJoin(students, eq(students.id, hostelVisits.studentId)).where(sql`(${hostelVisits.inAt} at time zone ${tz})::date = ${date}::date`).orderBy(desc(hostelVisits.inAt), asc(hostelVisits.id)).limit(200);
      return { date, today: rows.length, insideNow: rows.filter((r) => r.decision === 'allowed' && !r.outAt).length, flagged: rows.filter((r) => !r.approved).length, items: rows };
    }));

  app.post('/hostel/visits', { preHandler: hostel, schema: { tags, summary: 'A visitor arrives. Someone not on the approved list is held until a parent is called', body: z.object({
    studentId: uuid, visitorName: z.string().trim().min(2).max(80), relation: z.string().trim().max(40).default('') }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const q = orm(tx);
      const [st] = await q.select({ id: students.id }).from(students).where(eq(students.id, req.body.studentId));
      if (!st) throw notFound('Student');
      const list = await q.select({ name: hostelApprovedVisitors.name }).from(hostelApprovedVisitors).where(eq(hostelApprovedVisitors.studentId, st.id));
      const approved = list.some((v) => norm(v.name) === norm(req.body.visitorName));
      const [v] = await q.insert(hostelVisits).values({ schoolId, studentId: st.id, visitorName: req.body.visitorName, relation: req.body.relation, approved, decision: approved ? 'allowed' : 'denied', loggedBy: authOf(req).userId }).returning();
      return { id: v!.id, approved, decision: v!.decision, approvedList: list.map((x) => x.name) };
    });
    return reply.status(201).send(row);
  });

  app.post('/hostel/visits/:id/allow', { preHandler: hostel, schema: { tags, summary: 'Let a held visitor in after the parent confirmed by phone', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [v] = await orm(tx).update(hostelVisits).set({ decision: 'allowed' }).where(and(eq(hostelVisits.id, req.params.id), eq(hostelVisits.decision, 'denied'), isNull(hostelVisits.outAt))).returning({ id: hostelVisits.id });
      if (!v) throw notFound('Held visit');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'hostel.visit_allowed_after_call', entity: 'hostel_visit', entityId: v.id });
      return { ok: true };
    }));

  app.post('/hostel/visits/:id/out', { preHandler: hostel, schema: { tags, summary: 'A visitor leaves', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [v] = await orm(tx).update(hostelVisits).set({ outAt: sql`now()` }).where(and(eq(hostelVisits.id, req.params.id), eq(hostelVisits.decision, 'allowed'), isNull(hostelVisits.outAt))).returning({ id: hostelVisits.id });
      if (!v) throw notFound('Visitor inside');
      return { ok: true };
    }));

  // ── Health screening camp ───────────────────────────────────────────────────
  app.get('/health/camps', { preHandler: health, schema: { tags, summary: 'Camps with how many students are done and how many need a referral' } },
    async (req) => withTenant(req, (tx) => orm(tx).select({
      id: healthCamps.id, name: healthCamps.name, campOn: healthCamps.campOn, doctor: healthCamps.doctor,
      screened: sql<number>`(select count(*) from health_screenings s where s.camp_id = health_camps.id)::int`,
      referrals: sql<number>`(select count(*) from health_screenings s where s.camp_id = health_camps.id and s.referral)::int`,
    }).from(healthCamps).orderBy(desc(healthCamps.campOn), asc(healthCamps.id)).limit(50)));

  app.post('/health/camps', { preHandler: health, schema: { tags, summary: 'Plan a camp', body: z.object({ name: z.string().trim().min(3).max(80), campOn: isoDate, doctor: z.string().trim().max(80).default('') }) } },
    async (req, reply) => {
      const row = await withTenant(req, async (tx) => (await orm(tx).insert(healthCamps).values({ schoolId: schoolOf(req), ...req.body }).returning())[0]!);
      return reply.status(201).send(row);
    });

  app.put('/health/camps/:id/screenings', { preHandler: health, schema: { tags, summary: 'Save one student\'s check-up; BMI is worked out and a referral is flagged', params: id, body: z.object({
    studentId: uuid, heightCm: z.number().min(50).max(230), weightKg: z.number().min(10).max(200), visionL: z.string().trim().regex(/^\d{1,2}\/\d{1,3}$/).default('6/6'),
    visionR: z.string().trim().regex(/^\d{1,2}\/\d{1,3}$/).default('6/6'), dental: z.string().trim().min(2).max(60).default('Normal') }) } },
  async (req) => withTenant(req, async (tx) => {
    const b = req.body;
    const q = orm(tx);
    const [camp] = await q.select({ id: healthCamps.id }).from(healthCamps).where(eq(healthCamps.id, req.params.id));
    const [st] = await q.select({ id: students.id }).from(students).where(eq(students.id, b.studentId));
    if (!camp) throw notFound('Camp');
    if (!st) throw notFound('Student');
    const referral = needsReferral(b.visionL, b.visionR, b.dental);
    const v = { heightCm: b.heightCm, weightKg: b.weightKg, visionL: b.visionL, visionR: b.visionR, dental: b.dental, referral, createdBy: authOf(req).userId };
    await q.insert(healthScreenings).values({ schoolId: schoolOf(req), campId: camp.id, studentId: st.id, ...v })
      .onConflictDoUpdate({ target: [healthScreenings.campId, healthScreenings.studentId], set: v });
    const bmi = Math.round((10 * b.weightKg) / (b.heightCm / 100) ** 2) / 10;
    return { bmi, referral };
  }));

  // ── Exam malpractice ────────────────────────────────────────────────────────
  const examDesk = requirePerm('marks.enter', 'exams.manage');
  app.post('/exams/incidents', { preHandler: examDesk, schema: { tags, summary: 'Report unfair means. Parents are not told yet', body: z.object({
    studentId: uuid, examName: z.string().trim().min(3).max(100), kind: z.enum(['chit', 'copying', 'device', 'talking', 'impersonation']),
    statement: z.string().trim().min(5).max(1000), witness: z.string().trim().max(80).default('') }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const [st] = await orm(tx).select({ id: students.id }).from(students).where(eq(students.id, req.body.studentId));
      if (!st) throw notFound('Student');
      const [i] = await orm(tx).insert(examIncidents).values({ schoolId, ...req.body, reportedBy: authOf(req).userId }).returning();
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'exam.incident_reported', entity: 'exam_incident', entityId: i!.id });
      return i!;
    });
    return reply.status(201).send(row);
  });

  app.get('/exams/incidents', { preHandler: requirePerm('exams.manage'), schema: { tags, summary: 'Incidents for the exam committee' } },
    async (req) => withTenant(req, (tx) => orm(tx).select({ id: examIncidents.id, examName: examIncidents.examName, kind: examIncidents.kind, statement: examIncidents.statement, witness: examIncidents.witness, status: examIncidents.status, decision: examIncidents.decision, createdAt: examIncidents.createdAt, firstName: students.firstName, lastName: students.lastName })
      .from(examIncidents).innerJoin(students, eq(students.id, examIncidents.studentId)).orderBy(asc(examIncidents.status), desc(examIncidents.createdAt)).limit(100)));

  app.post('/exams/incidents/:id/decide', { preHandler: requirePerm('exams.manage'), schema: { tags, summary: 'The committee decides; only then are the parents informed', params: id, body: z.object({ decision: z.string().trim().min(3).max(300) }) } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const [row] = await orm(tx).update(examIncidents).set({ status: 'decided', decision: req.body.decision, decidedBy: a.userId })
        .where(and(eq(examIncidents.id, req.params.id), eq(examIncidents.status, 'reported'))).returning();
      if (!row) throw conflict('This incident was already decided.');
      await tellGuardians(tx, schoolOf(req), row.studentId, 'exam.incident', 'A note about the exam', `The exam committee has reviewed an incident in ${row.examName}. Please contact the school.`);
      await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: 'exam.incident_decided', entity: 'exam_incident', entityId: row.id });
      return row;
    }));
};

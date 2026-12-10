import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Config } from '../../config.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { orm, report } from '../../core/orm.js';
import { audit, enqueue, isoDate, todayIn } from '../../core/util.js';
import {
  classes, counsellorAppointments, counsellorCases, counsellorNotes, counsellorRequests, guardians, sections, students,
} from '../../db/schema.js';
import { getSettings } from '../settings/settings.service.js';
import { addDays } from '../leader/leader.routes.js';

const uuid = z.string().uuid();
const id = z.object({ id: uuid });

// ── Private text is stored encrypted. The key is per school, so one school's key never opens another's text. ──
const keyFor = (config: Config, schoolId: string) => Buffer.from(hkdfSync('sha256', config.SECRETS_KEY ?? config.JWT_SECRET, 'vidyaos', `counsellor:${schoolId}`, 32));

export function seal(config: Config, schoolId: string, plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyFor(config, schoolId), iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
}

/** Null when the text cannot be read (for example after the key was changed). */
export function open(config: Config, schoolId: string, stored: string): string | null {
  try {
    const raw = Buffer.from(stored, 'base64');
    const d = createDecipheriv('aes-256-gcm', keyFor(config, schoolId), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch { return null; }
}

const tzOf = async (tx: Tx, schoolId: string) => (await getSettings(tx, schoolId, ['school.timezone']))['school.timezone'];

async function assertChild(tx: Tx, req: FastifyRequest, studentId: string) {
  const [ok] = await orm(tx).select({ id: guardians.id }).from(guardians).where(and(eq(guardians.userId, authOf(req).userId), eq(guardians.studentId, studentId)));
  if (!ok) throw notFound('Student');
}

/** Everyone whose role has the counsellor permission, so a request reaches them and nobody else. */
const counsellorIds = async (tx: Tx) =>
  (await report<{ id: string }>(tx, sql`select u.id from users u join roles r on r.id = u.role_id where u.status = 'active' and 'counsellor.manage' = any(r.permissions)`)).map((r) => r.id);

async function tellGuardians(tx: Tx, schoolId: string, studentId: string, title: string, body: string) {
  const g = await orm(tx).select({ userId: guardians.userId }).from(guardians).where(eq(guardians.studentId, studentId));
  const userIds = g.map((x) => x.userId).filter((u): u is string => !!u);
  if (userIds.length) await enqueue(tx, schoolId, 'notify', { userIds, kind: 'counsellor', title, body, link: '/counselling' });
}

/** Early signals from totals the school already holds. Rules, not AI; each one says why. */
export const SIGNAL_RULES = { attendanceBelow: 75, minDays: 10, failedPapers: 3, incidents: 1, leaves: 4 } as const;

export const counsellorRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Counsellor'];
  const only = requirePerm('counsellor.manage');
  const config = () => app.deps.config;

  // ── Cases ───────────────────────────────────────────────────────────────────
  app.get('/counsellor/cases', { preHandler: only, schema: { tags, summary: 'Cases by code; names are shown only when a case is opened', querystring: z.object({ status: z.enum(['open', 'closed', 'all']).default('open') }) } },
    async (req) => withTenant(req, (tx) => report(tx, sql`
      select c.id, c.code, c.status, c.follow_up_on as "followUpOn", cl.name || '-' || s.name as "classLabel",
        (select max(n.session_on) from counsellor_notes n where n.case_id = c.id) as "lastSession"
      from counsellor_cases c join students st on st.id = c.student_id join classes cl on cl.id = st.class_id join sections s on s.id = st.section_id
      ${req.query.status === 'all' ? sql`` : sql`where c.status = ${req.query.status}`} order by c.follow_up_on nulls last, c.opened_at desc limit 200`)));

  app.post('/counsellor/cases', { preHandler: only, schema: { tags, summary: 'Open a case; it gets a code such as C-2026-0007', body: z.object({ studentId: uuid, followUpOn: isoDate.optional() }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        const [st] = await orm(tx).select({ id: students.id }).from(students).where(eq(students.id, req.body.studentId));
        if (!st) throw notFound('Student');
        const [open_] = await orm(tx).select({ id: counsellorCases.id }).from(counsellorCases).where(and(eq(counsellorCases.studentId, st.id), eq(counsellorCases.status, 'open')));
        if (open_) throw conflict('This student already has an open case.');
        const tz = await tzOf(tx, schoolId);
        const year = todayIn(tz).slice(0, 4);
        const [n] = await report<{ n: number }>(tx, sql`select next_number(${schoolId}, ${`counsellor:${year}`}) as n`);
        const code = `C-${year}-${String(n!.n).padStart(4, '0')}`;
        const [c] = await orm(tx).insert(counsellorCases).values({ schoolId, studentId: st.id, code, followUpOn: req.body.followUpOn ?? null, openedBy: authOf(req).userId }).returning();
        await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'counsellor.case_opened', entity: 'counsellor_case', entityId: c!.id });
        return { id: c!.id, code };
      });
      return reply.status(201).send(row);
    });

  app.get('/counsellor/cases/:id', { preHandler: only, schema: { tags, summary: 'One case with its notes. Reading it is recorded in the audit log', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const [c] = await report<{ id: string; code: string; status: string; followUpOn: string | null; firstName: string; lastName: string; classLabel: string; studentId: string }>(tx, sql`
        select c.id, c.code, c.status, c.follow_up_on as "followUpOn", st.first_name as "firstName", st.last_name as "lastName", st.id as "studentId", cl.name || '-' || s.name as "classLabel"
        from counsellor_cases c join students st on st.id = c.student_id join classes cl on cl.id = st.class_id join sections s on s.id = st.section_id where c.id = ${req.params.id}`);
      if (!c) throw notFound('Case');
      const notes = await orm(tx).select().from(counsellorNotes).where(eq(counsellorNotes.caseId, c.id)).orderBy(desc(counsellorNotes.sessionOn), desc(counsellorNotes.createdAt));
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'counsellor.case_viewed', entity: 'counsellor_case', entityId: c.id });
      return { ...c, notes: notes.map((n) => ({ id: n.id, sessionOn: n.sessionOn, body: open(config(), schoolId, n.bodyEnc) ?? '(cannot be read: the encryption key was changed)' })) };
    }));

  app.post('/counsellor/cases/:id/notes', { preHandler: only, schema: { tags, summary: 'Add a session note (stored encrypted)', params: id, body: z.object({
    sessionOn: isoDate, body: z.string().trim().min(3).max(4000), followUpOn: isoDate.optional() }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const [c] = await orm(tx).select().from(counsellorCases).where(eq(counsellorCases.id, req.params.id)).for('update');
      if (!c) throw notFound('Case');
      if (c.status === 'closed') throw conflict('This case is closed.');
      const [n] = await orm(tx).insert(counsellorNotes).values({ schoolId, caseId: c.id, sessionOn: req.body.sessionOn, bodyEnc: seal(config(), schoolId, req.body.body), createdBy: authOf(req).userId }).returning({ id: counsellorNotes.id });
      if (req.body.followUpOn) await orm(tx).update(counsellorCases).set({ followUpOn: req.body.followUpOn }).where(eq(counsellorCases.id, c.id));
      return n!;
    });
    return reply.status(201).send(row);
  });

  app.post('/counsellor/cases/:id/close', { preHandler: only, schema: { tags, summary: 'Close a case', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [c] = await orm(tx).update(counsellorCases).set({ status: 'closed', closedAt: sql`now()`, followUpOn: null })
        .where(and(eq(counsellorCases.id, req.params.id), eq(counsellorCases.status, 'open'))).returning({ id: counsellorCases.id });
      if (!c) throw notFound('Open case');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'counsellor.case_closed', entity: 'counsellor_case', entityId: c.id });
      return { ok: true };
    }));

  // ── Early signals (rule based) ──────────────────────────────────────────────
  app.get('/counsellor/signals', { preHandler: only, schema: { tags, summary: 'Students who may need a check-in, with the reason. A prompt to look, not a diagnosis' } },
    async (req) => withTenant(req, async (tx) => {
      const today = todayIn(await tzOf(tx, schoolOf(req)));
      const r = SIGNAL_RULES;
      const rows = await report<{ id: string; firstName: string; lastName: string; classLabel: string; attendance: string | null; days: number; failed: number; incidents: number; leaves: number }>(tx, sql`
        select st.id, st.first_name as "firstName", st.last_name as "lastName", cl.name || '-' || s.name as "classLabel",
          (select round(100.0 * count(*) filter (where a.status in ('P','L','H')) / nullif(count(*), 0), 0) from attendance a where a.student_id = st.id and a.date between ${addDays(today, -29)}::date and ${today}::date) as attendance,
          (select count(*)::int from attendance a where a.student_id = st.id and a.date between ${addDays(today, -29)}::date and ${today}::date) as days,
          (select count(*)::int from exam_marks m join exam_papers p on p.id = m.paper_id join exams e on e.id = p.exam_id
             where m.student_id = st.id and e.status = 'published' and not m.absent
               -- The pass mark the result was published with: the class group's, else the school's.
               and round(100.0 * m.marks / p.max_marks) < coalesce(
                 (select (g->>'passPercent')::int from jsonb_array_elements(coalesce(e.grading->'groups', '[]'::jsonb)) g
                    where cl.grade between (g->>'fromGrade')::int and (g->>'toGrade')::int limit 1),
                 (e.grading->>'passPercent')::int, 33)) as failed,
          (select count(*)::int from exam_incidents i where i.student_id = st.id and i.created_at > now() - interval '90 days') as incidents,
          (select count(*)::int from leave_requests l where l.student_id = st.id and l.status = 'approved' and l.from_date >= ${addDays(today, -29)}::date) as leaves
        from students st join classes cl on cl.id = st.class_id join sections s on s.id = st.section_id
        where st.status = 'active' and not exists (select 1 from counsellor_cases c where c.student_id = st.id and c.status = 'open')`);
      const items = rows.map((x) => {
        const why: string[] = [];
        const att = x.attendance === null ? null : Number(x.attendance);
        if (att !== null && x.days >= r.minDays && att < r.attendanceBelow) why.push(`Attendance ${att}% in the last 30 days`);
        if (x.failed >= r.failedPapers) why.push(`${x.failed} papers below 33%`);
        if (x.incidents >= r.incidents) why.push('An exam incident in the last 90 days');
        if (x.leaves >= r.leaves) why.push(`${x.leaves} approved leaves in the last 30 days`);
        return { studentId: x.id, name: `${x.firstName} ${x.lastName}`.trim(), classLabel: x.classLabel, why };
      }).filter((x) => x.why.length > 0).sort((a, b) => b.why.length - a.why.length || a.name.localeCompare(b.name)).slice(0, 50);
      return { rules: r, items };
    }));

  // ── Requests from families, readable by counsellors only ───────────────────
  app.get('/counsellor/requests', { preHandler: only, schema: { tags, summary: 'Requests to talk to the counsellor', querystring: z.object({ status: z.enum(['new', 'seen', 'scheduled', 'all']).default('new') }) } },
    async (req) => withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const rows = await orm(tx).select({
        id: counsellorRequests.id, status: counsellorRequests.status, noteEnc: counsellorRequests.noteEnc, createdAt: counsellorRequests.createdAt,
        studentId: students.id, firstName: students.firstName, lastName: students.lastName, className: classes.name, sectionName: sections.name,
      }).from(counsellorRequests).innerJoin(students, eq(students.id, counsellorRequests.studentId))
        .innerJoin(classes, eq(classes.id, students.classId)).innerJoin(sections, eq(sections.id, students.sectionId))
        .where(req.query.status === 'all' ? undefined : eq(counsellorRequests.status, req.query.status)).orderBy(asc(counsellorRequests.createdAt), asc(counsellorRequests.id)).limit(100);
      return rows.map(({ noteEnc, ...r }) => ({ ...r, note: noteEnc ? open(config(), schoolId, noteEnc) : null }));
    }));

  app.post('/counsellor/requests/:id/schedule', { preHandler: only, schema: { tags, summary: 'Book a time; the parent is told', params: id, body: z.object({ onDate: isoDate, atTime: z.string().trim().regex(/^\d{1,2}:\d{2}$/) }) } },
    async (req) => withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const [r] = await orm(tx).select().from(counsellorRequests).where(eq(counsellorRequests.id, req.params.id)).for('update');
      if (!r) throw notFound('Request');
      if (r.status === 'scheduled') throw conflict('A time was already booked for this request.');
      await orm(tx).insert(counsellorAppointments).values({ schoolId, studentId: r.studentId, counsellorId: authOf(req).userId, requestId: r.id, onDate: req.body.onDate, atTime: req.body.atTime });
      await orm(tx).update(counsellorRequests).set({ status: 'scheduled' }).where(eq(counsellorRequests.id, r.id));
      await tellGuardians(tx, schoolId, r.studentId, 'A counselling appointment is booked', `${req.body.onDate} at ${req.body.atTime}, at the counsellor's room.`);
      return { ok: true };
    }));

  app.post('/counsellor/requests/:id/seen', { preHandler: only, schema: { tags, summary: 'Mark a request as seen', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [r] = await orm(tx).update(counsellorRequests).set({ status: 'seen' }).where(and(eq(counsellorRequests.id, req.params.id), eq(counsellorRequests.status, 'new'))).returning({ id: counsellorRequests.id });
      if (!r) throw notFound('New request');
      return { ok: true };
    }));

  // ── Appointments ────────────────────────────────────────────────────────────
  app.get('/counsellor/appointments', { preHandler: only, schema: { tags, summary: 'Appointments from today on' } },
    async (req) => withTenant(req, async (tx) => {
      const today = todayIn(await tzOf(tx, schoolOf(req)));
      return report(tx, sql`
        select a.id, a.on_date as "onDate", a.at_time as "atTime", a.status, st.first_name as "firstName", st.last_name as "lastName"
        from counsellor_appointments a join students st on st.id = a.student_id where a.on_date >= ${today}::date and a.status = 'booked' order by a.on_date, a.at_time, a.id limit 100`);
    }));

  app.post('/counsellor/appointments/:id/:outcome', { preHandler: only, schema: { tags, summary: 'Mark an appointment done or cancelled', params: id.extend({ outcome: z.enum(['done', 'cancelled']) }) } },
    async (req) => withTenant(req, async (tx) => {
      const [a] = await orm(tx).update(counsellorAppointments).set({ status: req.params.outcome }).where(and(eq(counsellorAppointments.id, req.params.id), eq(counsellorAppointments.status, 'booked'))).returning({ id: counsellorAppointments.id });
      if (!a) throw notFound('Booked appointment');
      return { ok: true };
    }));
};

/** The parent's side shows requests and appointments, never notes or cases. */
export const counsellorParentRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (!authOf(req).isParent) throw forbidden('This section is for parents.'); });
  const tags = ['Parent app'];
  const child = z.object({ id: uuid });

  app.get('/parent/children/:id/counsellor', { schema: { tags, summary: 'My requests to the counsellor and booked appointments (never the notes)', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const today = todayIn(await tzOf(tx, schoolOf(req)));
      const requests = await orm(tx).select({ id: counsellorRequests.id, status: counsellorRequests.status, createdAt: counsellorRequests.createdAt })
        .from(counsellorRequests).where(eq(counsellorRequests.studentId, req.params.id)).orderBy(desc(counsellorRequests.createdAt)).limit(10);
      const appointments = await report(tx, sql`
        select id, on_date as "onDate", at_time as "atTime" from counsellor_appointments where student_id = ${req.params.id} and status = 'booked' and on_date >= ${today}::date order by on_date, at_time`);
      return { requests, appointments };
    }));

  app.post('/parent/children/:id/counsellor', { schema: { tags, summary: 'Ask for a private talk with the counsellor. Only counsellors can read it', params: child, body: z.object({ note: z.string().trim().max(1000).default('') }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const out = await withTenant(req, async (tx) => {
        await assertChild(tx, req, req.params.id);
        const [open_] = await orm(tx).select({ id: counsellorRequests.id }).from(counsellorRequests).where(and(eq(counsellorRequests.studentId, req.params.id), eq(counsellorRequests.status, 'new')));
        if (open_) throw badRequest('There is already a request waiting for the counsellor.');
        const [r] = await orm(tx).insert(counsellorRequests).values({
          schoolId, studentId: req.params.id, requestedBy: authOf(req).userId, noteEnc: req.body.note ? seal(app.deps.config, schoolId, req.body.note) : null,
        }).returning({ id: counsellorRequests.id });
        const to = await counsellorIds(tx);
        if (to.length) await enqueue(tx, schoolId, 'notify', { userIds: to, kind: 'counsellor', title: 'A new counselling request', body: 'Open the counsellor desk to read it.', link: '/counsellor' });
        return r!;
      });
      return reply.status(201).send(out);
    });
};

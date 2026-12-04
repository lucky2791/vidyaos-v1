import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, daysBetween, enqueue, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { appraisals, expenseClaims, staffDocuments, trainingRecords, users } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
const uuid = z.string().uuid();
const todayOf = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);

/** CBSE asks for this many hours of training a year. */
export const CPD_TARGET_HOURS = 50;
/** One local-travel claim above this needs the Principal. */
export const TRAVEL_LIMIT_PAISE = 50_000;

/** expired, soon (within 30 days), later (within 90) or ok. */
const docState = (expiresOn: string | null, today: string) => {
  if (!expiresOn) return { state: 'ok' as const, daysLeft: null };
  const daysLeft = daysBetween(today, expiresOn);
  return { state: daysLeft < 0 ? 'expired' as const : daysLeft <= 30 ? 'soon' as const : daysLeft <= 90 ? 'later' as const : 'ok' as const, daysLeft };
};

const goal = z.object({ title: z.string().trim().min(2).max(120), target: z.string().trim().max(60).default(''), achieved: z.string().trim().max(60).default(''), rating: z.number().int().min(1).max(5) });

export const hrDeskRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Staff HR'];
  const manage = requirePerm('hr.manage');

  // ── Documents that expire ───────────────────────────────────────────────────
  app.get('/hr/documents', { preHandler: manage, schema: { tags, summary: 'Staff documents by how soon they expire' } },
    async (req) => withTenant(req, async (tx) => {
      const today = await todayOf(tx, schoolOf(req));
      const rows = await orm(tx).select({ id: staffDocuments.id, userId: staffDocuments.userId, kind: staffDocuments.kind, expiresOn: staffDocuments.expiresOn, note: staffDocuments.note, name: users.name, designation: users.designation })
        .from(staffDocuments).innerJoin(users, eq(users.id, staffDocuments.userId)).orderBy(asc(staffDocuments.expiresOn), asc(staffDocuments.id)).limit(300);
      const items = rows.map((r) => ({ ...r, ...docState(r.expiresOn, today) })).filter((r) => r.expiresOn !== null);
      const count = (s: string) => items.filter((i) => i.state === s).length;
      return {
        expired: count('expired'), soon: count('soon'), later: count('later'), items: items.filter((i) => i.state !== 'ok'),
        // A person whose licence or police check has lapsed must not be put on duty.
        blocked: [...new Set(items.filter((i) => i.state === 'expired').map((i) => i.name))],
      };
    }));

  app.post('/hr/documents', { preHandler: manage, schema: { tags, summary: 'Record a staff document and when it expires', body: z.object({
    userId: uuid, kind: z.string().trim().min(2).max(60), expiresOn: isoDate.nullable().default(null), note: z.string().trim().max(120).default('') }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const [u] = await orm(tx).select({ id: users.id }).from(users).where(eq(users.id, req.body.userId));
      if (!u) throw notFound('Staff member');
      return (await orm(tx).insert(staffDocuments).values({ schoolId, ...req.body }).returning())[0]!;
    });
    return reply.status(201).send(row);
  });

  app.post('/hr/documents/remind', { preHandler: manage, schema: { tags, summary: 'Remind everyone whose document has expired or expires within 30 days' } },
    async (req) => withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const today = await todayOf(tx, schoolId);
      const rows = await orm(tx).select({ userId: staffDocuments.userId, kind: staffDocuments.kind, expiresOn: staffDocuments.expiresOn }).from(staffDocuments);
      const due = rows.filter((r) => r.expiresOn && docState(r.expiresOn, today).state !== 'later' && docState(r.expiresOn, today).state !== 'ok');
      for (const r of due) {
        await enqueue(tx, schoolId, 'notify', { userIds: [r.userId], kind: 'hr.document_expiry', title: `${r.kind} needs renewal`, body: `Expires ${r.expiresOn}. Please give the renewed copy to the office.`, link: '/hr' });
      }
      return { reminded: new Set(due.map((d) => d.userId)).size };
    }));

  // ── Appraisals ──────────────────────────────────────────────────────────────
  const shapeAppraisal = (a: typeof appraisals.$inferSelect) => {
    const goals = (a.goals ?? []) as z.infer<typeof goal>[];
    return { ...a, goals, overall: goals.length ? Math.round((10 * goals.reduce((s, g) => s + g.rating, 0)) / goals.length) / 10 : null };
  };

  app.get('/hr/appraisals', { preHandler: manage, schema: { tags, summary: 'Appraisals of all staff' } },
    async (req) => withTenant(req, async (tx) => (await orm(tx).select({ a: appraisals, name: users.name }).from(appraisals).innerJoin(users, eq(users.id, appraisals.userId)).orderBy(desc(appraisals.createdAt), asc(appraisals.id)).limit(200))
      .map((r) => ({ ...shapeAppraisal(r.a), name: r.name }))));

  app.get('/hr/appraisals/me', { schema: { tags, summary: 'Appraisals shared with me' } },
    async (req) => withTenant(req, async (tx) => (await orm(tx).select().from(appraisals).where(and(eq(appraisals.userId, authOf(req).userId), inArray(appraisals.status, ['shared', 'signed']))).orderBy(desc(appraisals.createdAt))).map(shapeAppraisal)));

  app.put('/hr/appraisals', { preHandler: manage, schema: { tags, summary: 'Write or update a draft appraisal', body: z.object({
    userId: uuid, period: z.string().trim().min(3).max(30), goals: z.array(goal).min(1).max(12), selfRating: z.number().min(1).max(5).optional() }) } },
  async (req) => withTenant(req, async (tx) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    const [u] = await orm(tx).select({ id: users.id }).from(users).where(eq(users.id, b.userId));
    if (!u) throw notFound('Staff member');
    const [row] = await orm(tx).insert(appraisals).values({ schoolId, userId: b.userId, period: b.period, goals: b.goals, selfRating: b.selfRating ?? null, reviewerId: authOf(req).userId })
      .onConflictDoUpdate({ target: [appraisals.userId, appraisals.period], set: { goals: b.goals, selfRating: b.selfRating ?? null, reviewerId: authOf(req).userId }, setWhere: eq(appraisals.status, 'draft') }).returning();
    if (!row) throw conflict('This appraisal was already shared and cannot be changed.');
    return shapeAppraisal(row);
  }));

  app.post('/hr/appraisals/:id/share', { preHandler: manage, schema: { tags, summary: 'Share with the teacher for comments before sign-off', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [row] = await orm(tx).update(appraisals).set({ status: 'shared' }).where(and(eq(appraisals.id, req.params.id), eq(appraisals.status, 'draft'))).returning();
      if (!row) throw conflict('Only a draft can be shared.');
      await enqueue(tx, schoolOf(req), 'notify', { userIds: [row.userId], kind: 'hr.appraisal_shared', title: `Your ${row.period} appraisal is ready`, body: 'Please read it and add your comments.', link: '/hr' });
      return shapeAppraisal(row);
    }));

  app.post('/hr/appraisals/:id/comment', { schema: { tags, summary: 'The appraised person adds a comment', params: id, body: z.object({ comment: z.string().trim().min(2).max(1000) }) } },
    async (req) => withTenant(req, async (tx) => {
      const [row] = await orm(tx).update(appraisals).set({ teacherComment: req.body.comment })
        .where(and(eq(appraisals.id, req.params.id), eq(appraisals.userId, authOf(req).userId), eq(appraisals.status, 'shared'))).returning();
      if (!row) throw notFound('Shared appraisal');
      return shapeAppraisal(row);
    }));

  app.post('/hr/appraisals/:id/sign', { preHandler: manage, schema: { tags, summary: 'Sign off a shared appraisal', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [row] = await orm(tx).update(appraisals).set({ status: 'signed' }).where(and(eq(appraisals.id, req.params.id), eq(appraisals.status, 'shared'))).returning();
      if (!row) throw conflict('Only a shared appraisal can be signed off.');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'hr.appraisal_signed', entity: 'appraisal', entityId: row.id });
      return shapeAppraisal(row);
    }));

  // ── Expense claims ──────────────────────────────────────────────────────────
  app.get('/hr/claims/me', { schema: { tags, summary: 'My expense claims and this year\'s totals' } },
    async (req) => withTenant(req, async (tx) => {
      const items = await orm(tx).select().from(expenseClaims).where(eq(expenseClaims.userId, authOf(req).userId)).orderBy(desc(expenseClaims.claimDate), desc(expenseClaims.createdAt)).limit(100);
      const sum = (s: string) => items.filter((i) => i.status === s).reduce((t, i) => t + i.amountPaise, 0);
      return { paidPaise: sum('approved'), pendingPaise: sum('pending'), travelLimitPaise: TRAVEL_LIMIT_PAISE, items };
    }));

  app.post('/hr/claims', { schema: { tags, summary: 'File an expense claim', body: z.object({
    kind: z.string().trim().min(2).max(40), purpose: z.string().trim().min(3).max(200), amountPaise: z.number().int().min(100).max(10_000_000), claimDate: isoDate.optional() }) } },
  async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const [c] = await orm(tx).insert(expenseClaims).values({ schoolId, userId: authOf(req).userId, ...req.body, claimDate: req.body.claimDate ?? (await todayOf(tx, schoolId)) }).returning();
      return { ...c!, overLimit: req.body.kind.toLowerCase().includes('travel') && req.body.amountPaise > TRAVEL_LIMIT_PAISE };
    });
    return reply.status(201).send(row);
  });

  app.get('/hr/claims', { preHandler: manage, schema: { tags, summary: 'Claims waiting for a decision' } },
    async (req) => withTenant(req, (tx) => orm(tx).select({ id: expenseClaims.id, kind: expenseClaims.kind, purpose: expenseClaims.purpose, amountPaise: expenseClaims.amountPaise, claimDate: expenseClaims.claimDate, name: users.name })
      .from(expenseClaims).innerJoin(users, eq(users.id, expenseClaims.userId)).where(eq(expenseClaims.status, 'pending')).orderBy(asc(expenseClaims.claimDate), asc(expenseClaims.id)).limit(100)));

  app.post('/hr/claims/:id/decide', { preHandler: manage, schema: { tags, summary: 'Approve or reject a claim (it is paid with the next salary)', params: id, body: z.object({ decision: z.enum(['approved', 'rejected']) }) } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const [row] = await orm(tx).update(expenseClaims).set({ status: req.body.decision, decidedBy: a.userId, decidedAt: sql`now()` })
        .where(and(eq(expenseClaims.id, req.params.id), eq(expenseClaims.status, 'pending'), sql`${expenseClaims.userId} <> ${a.userId}`)).returning();
      if (!row) throw badRequest('This claim is not waiting, or it is your own.');
      await enqueue(tx, schoolOf(req), 'notify', { userIds: [row.userId], kind: 'hr.claim_decided', title: `Expense claim ${req.body.decision}`, body: row.purpose.slice(0, 100), link: '/hr' });
      await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: `hr.claim_${req.body.decision}`, entity: 'expense_claim', entityId: row.id });
      return row;
    }));

  // ── Training (CPD) ──────────────────────────────────────────────────────────
  app.get('/hr/training/me', { schema: { tags, summary: 'My training hours against the yearly target' } },
    async (req) => withTenant(req, async (tx) => {
      const items = await orm(tx).select().from(trainingRecords).where(eq(trainingRecords.userId, authOf(req).userId)).orderBy(desc(trainingRecords.createdAt)).limit(100);
      const done = items.filter((i) => i.status === 'done').reduce((s, i) => s + i.hours, 0);
      return { targetHours: CPD_TARGET_HOURS, doneHours: done, leftHours: Math.max(0, CPD_TARGET_HOURS - done), items };
    }));

  app.post('/hr/training', { schema: { tags, summary: 'Add a course', body: z.object({ title: z.string().trim().min(3).max(120), hours: z.number().positive().max(200), done: z.boolean().default(false) }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => (await orm(tx).insert(trainingRecords).values({
        schoolId, userId: authOf(req).userId, title: req.body.title, hours: req.body.hours, status: req.body.done ? 'done' : 'in_progress', completedOn: req.body.done ? await todayOf(tx, schoolId) : null }).returning())[0]!);
      return reply.status(201).send(row);
    });

  app.post('/hr/training/:id/complete', { schema: { tags, summary: 'Mark my course finished', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [row] = await orm(tx).update(trainingRecords).set({ status: 'done', completedOn: await todayOf(tx, schoolOf(req)) })
        .where(and(eq(trainingRecords.id, req.params.id), eq(trainingRecords.userId, authOf(req).userId), eq(trainingRecords.status, 'in_progress'))).returning();
      if (!row) throw notFound('Course in progress');
      return row;
    }));
};

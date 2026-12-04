import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { orm, report } from '../../core/orm.js';
import { audit, enqueue, isoDate, todayIn } from '../../core/util.js';
import {
  careerResults, ebooks, flashcardProgress, flashcards, guardians, scholarshipApplications, storeItems, storeOrderLines, storeOrders, students, surveyResponses, surveys,
} from '../../db/schema.js';
import { getSettings } from '../settings/settings.service.js';
import { addDays } from '../leader/leader.routes.js';

const uuid = z.string().uuid();
const id = z.object({ id: uuid });
const child = z.object({ id: uuid });
const todayOf = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);

async function assertChild(tx: Tx, req: FastifyRequest, studentId: string) {
  const [ok] = await orm(tx).select({ id: guardians.id }).from(guardians).where(and(eq(guardians.userId, authOf(req).userId), eq(guardians.studentId, studentId)));
  if (!ok) throw notFound('Student');
}

async function tellGuardians(tx: Tx, schoolId: string, studentId: string, kind: string, title: string, body: string, link: string) {
  const g = await orm(tx).select({ userId: guardians.userId }).from(guardians).where(eq(guardians.studentId, studentId));
  const userIds = g.map((x) => x.userId).filter((u): u is string => !!u);
  if (userIds.length) await enqueue(tx, schoolId, 'notify', { userIds, kind, title, body, link });
}

// ── Career quiz: plain scoring, no AI ───────────────────────────────────────
export const CAREER_AREAS = {
  analytical: { label: 'Science and numbers', streams: ['Science (PCM or PCB)', 'Computer science and data'] },
  creative: { label: 'Arts and design', streams: ['Humanities with arts', 'Design, media and communication'] },
  social: { label: 'People and service', streams: ['Humanities (psychology, education, law)', 'Health sciences'] },
  business: { label: 'Business and leading', streams: ['Commerce', 'Management and entrepreneurship'] },
} as const;
type Area = keyof typeof CAREER_AREAS;

export const CAREER_QUESTIONS: { area: Area; text: string }[] = [
  { area: 'analytical', text: 'I enjoy working out how things work, or solving puzzles and number problems.' },
  { area: 'creative', text: 'I like drawing, writing, music or making things that look or sound good.' },
  { area: 'social', text: 'I like helping friends with their problems and explaining things to others.' },
  { area: 'business', text: 'I like organising events or leading a group to get something done.' },
  { area: 'analytical', text: 'I am curious about experiments, machines or computers.' },
  { area: 'creative', text: 'I often come up with new ideas and different ways of doing things.' },
  { area: 'social', text: 'I would be happy in a job where I look after or teach people.' },
  { area: 'business', text: 'I like buying, selling, saving money or running a small shop or stall.' },
  { area: 'analytical', text: 'I like finding the reason behind things, even when it takes time.' },
  { area: 'creative', text: 'I enjoy plays, films, design or telling stories.' },
  { area: 'social', text: 'I notice when someone is upset and want to help.' },
  { area: 'business', text: 'I like to take decisions and take charge of plans.' },
];

export function careerScores(answers: number[]) {
  const total: Record<Area, number> = { analytical: 0, creative: 0, social: 0, business: 0 };
  answers.forEach((a, i) => { total[CAREER_QUESTIONS[i]!.area] += a; });
  const order = (Object.keys(total) as Area[]).sort((x, y) => total[y] - total[x]);
  return { scores: total, top: order.slice(0, 2) };
}

// ── Flashcards: Leitner boxes ──
const BOX_DAYS = [1, 2, 4, 8, 16];
export const nextBox = (box: number, known: boolean) => (known ? Math.min(5, box + 1) : 1);
export const dueInDays = (box: number) => BOX_DAYS[box - 1]!;
const NEW_PER_DAY = 10;

// ── Surveys ──
const question = z.discriminatedUnion('type', [
  z.object({ id: z.string().regex(/^[a-z0-9_]{1,20}$/), text: z.string().trim().min(3).max(200), type: z.literal('rating') }),
  z.object({ id: z.string().regex(/^[a-z0-9_]{1,20}$/), text: z.string().trim().min(3).max(200), type: z.literal('text') }),
  z.object({ id: z.string().regex(/^[a-z0-9_]{1,20}$/), text: z.string().trim().min(3).max(200), type: z.literal('choice'), options: z.array(z.string().trim().min(1).max(60)).min(2).max(8) }),
]);
type Question = z.infer<typeof question>;

export function checkAnswers(qs: Question[], answers: Record<string, unknown>) {
  const out: Record<string, string | number> = {};
  for (const q of qs) {
    const a = answers[q.id];
    if (q.type === 'text') { if (typeof a === 'string' && a.trim()) out[q.id] = a.trim().slice(0, 500); continue; }
    if (q.type === 'rating') { if (!Number.isInteger(a) || (a as number) < 1 || (a as number) > 5) throw badRequest(`Rate "${q.text}" from 1 to 5.`); out[q.id] = a as number; continue; }
    if (typeof a !== 'string' || !q.options.includes(a)) throw badRequest(`Choose one answer for "${q.text}".`);
    out[q.id] = a;
  }
  return out;
}

const sellable = (i: { sellable: boolean; pricePaise: number | null }) => i.sellable && i.pricePaise !== null;

/** Staff side: surveys, scholarships, store orders, flashcards and e-books. */
export const familyStaffRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Family hub'];

  // Surveys
  app.post('/family/surveys', { preHandler: requirePerm('circulars.write'), schema: { tags, summary: 'Start a survey for parents', body: z.object({
    title: z.string().trim().min(3).max(120), description: z.string().trim().max(500).default(''), closesOn: isoDate, questions: z.array(question).min(1).max(15) }) } },
  async (req, reply) => {
    const ids = req.body.questions.map((q) => q.id);
    if (new Set(ids).size !== ids.length) throw badRequest('Each question needs its own id.');
    const row = await withTenant(req, async (tx) => (await orm(tx).insert(surveys).values({ schoolId: schoolOf(req), ...req.body, createdBy: authOf(req).userId }).returning())[0]!);
    return reply.status(201).send(row);
  });

  app.get('/family/surveys', { preHandler: requirePerm('circulars.write'), schema: { tags, summary: 'Surveys with how many parents answered' } },
    async (req) => withTenant(req, (tx) => report(tx, sql`
      select s.id, s.title, s.closes_on as "closesOn", (select count(*)::int from survey_responses r where r.survey_id = s.id) as responses
      from surveys s order by s.created_at desc, s.id limit 50`)));

  app.get('/family/surveys/:id/results', { preHandler: requirePerm('circulars.write'), schema: { tags, summary: 'Results, with no names', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [s] = await orm(tx).select().from(surveys).where(eq(surveys.id, req.params.id));
      if (!s) throw notFound('Survey');
      const rows = await orm(tx).select({ answers: surveyResponses.answers }).from(surveyResponses).where(eq(surveyResponses.surveyId, s.id));
      const qs = s.questions as Question[];
      return {
        title: s.title, responses: rows.length,
        questions: qs.map((q) => {
          const given = rows.map((r) => (r.answers as Record<string, string | number>)[q.id]).filter((v) => v !== undefined);
          if (q.type === 'rating') {
            const nums = given as number[];
            return { id: q.id, text: q.text, type: q.type, average: nums.length ? Math.round((10 * nums.reduce((a, b) => a + b, 0)) / nums.length) / 10 : null, spread: [1, 2, 3, 4, 5].map((n) => nums.filter((x) => x === n).length) };
          }
          if (q.type === 'choice') return { id: q.id, text: q.text, type: q.type, counts: q.options.map((o) => ({ option: o, count: given.filter((g) => g === o).length })) };
          return { id: q.id, text: q.text, type: q.type, comments: (given as string[]).slice(0, 50) };
        }),
      };
    }));

  // Scholarships
  const fees = requirePerm('fees.write');
  app.get('/family/scholarships', { preHandler: fees, schema: { tags, summary: 'Scholarship applications', querystring: z.object({ status: z.enum(['applied', 'approved', 'rejected', 'all']).default('applied') }) } },
    async (req) => withTenant(req, (tx) => orm(tx).select({
      id: scholarshipApplications.id, scheme: scholarshipApplications.scheme, reason: scholarshipApplications.reason, status: scholarshipApplications.status,
      discountPercent: scholarshipApplications.discountPercent, decisionNote: scholarshipApplications.decisionNote, createdAt: scholarshipApplications.createdAt,
      firstName: students.firstName, lastName: students.lastName,
    }).from(scholarshipApplications).innerJoin(students, eq(students.id, scholarshipApplications.studentId))
      .where(req.query.status === 'all' ? undefined : eq(scholarshipApplications.status, req.query.status)).orderBy(asc(scholarshipApplications.createdAt), asc(scholarshipApplications.id)).limit(200)));

  app.post('/family/scholarships/:id/decide', { preHandler: fees, schema: { tags, summary: 'Approve with a discount, or reject. The discount is recorded; it is not applied to invoices automatically', params: id, body: z.object({
    decision: z.enum(['approved', 'rejected']), discountPercent: z.number().int().min(1).max(100).optional(), note: z.string().trim().max(300).default('') }) } },
  async (req) => withTenant(req, async (tx) => {
    if (req.body.decision === 'approved' && !req.body.discountPercent) throw badRequest('Say what percent discount is approved.');
    const [a] = await orm(tx).select().from(scholarshipApplications).where(eq(scholarshipApplications.id, req.params.id)).for('update');
    if (!a) throw notFound('Application');
    if (a.status !== 'applied') throw conflict('This application was already decided.');
    await orm(tx).update(scholarshipApplications).set({
      status: req.body.decision, discountPercent: req.body.decision === 'approved' ? req.body.discountPercent! : null, decisionNote: req.body.note, decidedBy: authOf(req).userId, decidedAt: sql`now()`,
    }).where(eq(scholarshipApplications.id, a.id));
    await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'scholarship.decided', entity: 'scholarship', entityId: a.id, meta: { decision: req.body.decision } });
    await tellGuardians(tx, schoolOf(req), a.studentId, 'scholarship', req.body.decision === 'approved' ? `Scholarship approved: ${req.body.discountPercent}%` : 'Scholarship application decided',
      req.body.note || (req.body.decision === 'approved' ? 'The accounts office will apply it to the fees.' : 'Please speak to the office for details.'), '/scholarship');
    return { ok: true };
  }));

  // Store: price list and parents' orders
  const store = requirePerm('store.manage');
  app.put('/store/items/:id/price', { preHandler: store, schema: { tags, summary: 'Set the price and whether parents can order it', params: id, body: z.object({ pricePaise: z.number().int().min(0).max(10_000_000), sellable: z.boolean() }) } },
    async (req) => withTenant(req, async (tx) => {
      const [i] = await orm(tx).update(storeItems).set(req.body).where(eq(storeItems.id, req.params.id)).returning({ id: storeItems.id });
      if (!i) throw notFound('Item');
      return { ok: true };
    }));

  app.get('/store/orders', { preHandler: store, schema: { tags, summary: 'Parents\' orders', querystring: z.object({ status: z.enum(['placed', 'ready', 'collected', 'cancelled', 'all']).default('placed') }) } },
    async (req) => withTenant(req, (tx) => report(tx, sql`
      select o.id, o.status, o.total_paise as "totalPaise", o.created_at as "createdAt", st.first_name as "firstName", st.last_name as "lastName",
        (select json_agg(json_build_object('name', i.name, 'qty', l.qty, 'pricePaise', l.price_paise) order by i.name) from store_order_lines l join store_items i on i.id = l.item_id where l.order_id = o.id) as lines
      from store_orders o join students st on st.id = o.student_id
      ${req.query.status === 'all' ? sql`` : sql`where o.status = ${req.query.status}`} order by o.created_at, o.id limit 200`)));

  app.post('/store/orders/:id/ready', { preHandler: store, schema: { tags, summary: 'Pack the order: stock is taken now and the parent is told to collect', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      const [o] = await q.select().from(storeOrders).where(eq(storeOrders.id, req.params.id)).for('update');
      if (!o) throw notFound('Order');
      if (o.status !== 'placed') throw conflict(`This order is already ${o.status}.`);
      const lines = await q.select().from(storeOrderLines).where(eq(storeOrderLines.orderId, o.id));
      const items = await q.select().from(storeItems).where(inArray(storeItems.id, lines.map((l) => l.itemId))).orderBy(asc(storeItems.id)).for('update');
      const byId = new Map(items.map((i) => [i.id, i]));
      for (const l of lines) { const i = byId.get(l.itemId)!; if (i.stock < l.qty) throw badRequest(`Only ${i.stock} ${i.unit} of ${i.name} in stock.`); }
      for (const l of lines) await q.update(storeItems).set({ stock: byId.get(l.itemId)!.stock - l.qty }).where(eq(storeItems.id, l.itemId));
      await q.update(storeOrders).set({ status: 'ready', readyAt: sql`now()` }).where(eq(storeOrders.id, o.id));
      await tellGuardians(tx, schoolOf(req), o.studentId, 'store', 'Your school store order is ready', 'Please collect it from the store counter and pay there.', '/store');
      return { ok: true };
    }));

  app.post('/store/orders/:id/collected', { preHandler: store, schema: { tags, summary: 'Handed over (paid at the counter)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [o] = await orm(tx).update(storeOrders).set({ status: 'collected', collectedAt: sql`now()` }).where(and(eq(storeOrders.id, req.params.id), eq(storeOrders.status, 'ready'))).returning({ id: storeOrders.id });
      if (!o) throw notFound('Ready order');
      return { ok: true };
    }));

  // Flashcards
  app.post('/family/flashcards', { preHandler: requirePerm('marks.enter', 'exams.manage'), schema: { tags, summary: 'Add a flashcard for a class', body: z.object({
    classId: uuid, subject: z.string().trim().min(2).max(60), front: z.string().trim().min(2).max(300), back: z.string().trim().min(1).max(500) }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => (await orm(tx).insert(flashcards).values({ schoolId: schoolOf(req), ...req.body, createdBy: authOf(req).userId }).returning())[0]!);
    return reply.status(201).send(row);
  });

  app.get('/family/flashcards', { preHandler: requirePerm('marks.enter', 'exams.manage'), schema: { tags, summary: 'Flashcards of a class', querystring: z.object({ classId: uuid }) } },
    async (req) => withTenant(req, (tx) => orm(tx).select().from(flashcards).where(eq(flashcards.classId, req.query.classId)).orderBy(asc(flashcards.subject), asc(flashcards.createdAt)).limit(500)));

  app.delete('/family/flashcards/:id', { preHandler: requirePerm('marks.enter', 'exams.manage'), schema: { tags, summary: 'Remove a flashcard', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const gone = await orm(tx).delete(flashcards).where(eq(flashcards.id, req.params.id)).returning({ id: flashcards.id });
      if (!gone.length) throw notFound('Flashcard');
      return { ok: true };
    }));

  // E-books
  const lib = requirePerm('library.manage');
  app.post('/family/ebooks', { preHandler: lib, schema: { tags, summary: 'Add an e-book link (https only); no class means every class', body: z.object({
    classId: uuid.optional(), subject: z.string().trim().max(60).default(''), title: z.string().trim().min(2).max(140), url: z.string().url().max(500).refine((u) => u.startsWith('https://'), 'Use an https link.') }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => (await orm(tx).insert(ebooks).values({ schoolId: schoolOf(req), ...req.body, classId: req.body.classId ?? null, addedBy: authOf(req).userId }).returning())[0]!);
    return reply.status(201).send(row);
  });

  app.get('/family/ebooks', { preHandler: lib, schema: { tags, summary: 'All e-books' } },
    async (req) => withTenant(req, (tx) => orm(tx).select().from(ebooks).orderBy(desc(ebooks.createdAt)).limit(300)));

  app.delete('/family/ebooks/:id', { preHandler: lib, schema: { tags, summary: 'Remove an e-book', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const gone = await orm(tx).delete(ebooks).where(eq(ebooks.id, req.params.id)).returning({ id: ebooks.id });
      if (!gone.length) throw notFound('E-book');
      return { ok: true };
    }));
};

/** Parent side of the same features. Every child id is checked against the guardian links. */
export const familyParentRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (!authOf(req).isParent) throw forbidden('This section is for parents.'); });
  const tags = ['Parent app'];

  // Activities: house, points and clubs (from what the sports desk already records)
  app.get('/parent/children/:id/activities', { schema: { tags, summary: 'House, points, clubs and recent awards', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const [house] = await report<{ id: string; name: string; color: string; housePoints: number; mine: number }>(tx, sql`
        select h.id, h.name, h.color,
          (select coalesce(sum(points), 0)::int from house_points p where p.house_id = h.id) as house_points,
          (select coalesce(sum(points), 0)::int from house_points p where p.student_id = ${req.params.id}) as mine
        from house_members m join houses h on h.id = m.house_id where m.student_id = ${req.params.id}`);
      const clubs = await report<{ id: string; name: string; venue: string; schedule: string }>(tx, sql`
        select c.id, c.name, c.venue, c.schedule from club_members m join clubs c on c.id = m.club_id where m.student_id = ${req.params.id} order by c.name`);
      const awards = await report<{ points: number; reason: string; event: string; createdAt: string }>(tx, sql`
        select points, reason, event, created_at as "createdAt" from house_points where student_id = ${req.params.id} order by created_at desc limit 20`);
      const achievements = await report<{ title: string; level: string; position: string; onDate: string }>(tx, sql`
        select title, level, position, on_date as "onDate" from achievements where student_id = ${req.params.id} order by on_date desc, id limit 20`);
      return { house: house ?? null, clubs, awards, achievements };
    }));

  // Career quiz
  app.get('/parent/children/:id/career', { schema: { tags, summary: 'The questions and the last result', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const [last] = await orm(tx).select().from(careerResults).where(eq(careerResults.studentId, req.params.id)).orderBy(desc(careerResults.createdAt)).limit(1);
      return {
        questions: CAREER_QUESTIONS.map((q) => q.text), scale: ['Not like me', 'A little', 'Quite like me', 'Very much like me'],
        last: last ? { takenAt: last.createdAt, ...describeCareer(last.top as Area[], last.scores as Record<Area, number>) } : null,
      };
    }));

  app.post('/parent/children/:id/career', { schema: { tags, summary: 'Score the quiz; it is a guide for a talk, not a verdict', params: child, body: z.object({
    answers: z.array(z.number().int().min(1).max(4)).length(CAREER_QUESTIONS.length) }) } },
  async (req, reply) => {
    const out = await withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const r = careerScores(req.body.answers);
      await orm(tx).insert(careerResults).values({ schoolId: schoolOf(req), studentId: req.params.id, scores: r.scores, top: r.top, takenBy: authOf(req).userId });
      return describeCareer(r.top, r.scores);
    });
    return reply.status(201).send(out);
  });

  // Surveys
  app.get('/parent/surveys', { schema: { tags, summary: 'Open surveys and whether I answered' } },
    async (req) => withTenant(req, async (tx) => {
      const today = await todayOf(tx, schoolOf(req));
      const rows = await orm(tx).select({ id: surveys.id, title: surveys.title, description: surveys.description, closesOn: surveys.closesOn, questions: surveys.questions }).from(surveys)
        .where(sql`${surveys.closesOn} >= ${today}::date`).orderBy(asc(surveys.closesOn), asc(surveys.id));
      const mine = await orm(tx).select({ surveyId: surveyResponses.surveyId }).from(surveyResponses).where(eq(surveyResponses.userId, authOf(req).userId));
      const done = new Set(mine.map((m) => m.surveyId));
      return rows.map((r) => ({ ...r, answered: done.has(r.id) }));
    }));

  app.post('/parent/surveys/:id/respond', { schema: { tags, summary: 'Answer a survey once', params: id, body: z.object({ answers: z.record(z.string(), z.union([z.string(), z.number()])) }) } },
    async (req, reply) => {
      await withTenant(req, async (tx) => {
        const today = await todayOf(tx, schoolOf(req));
        const [s] = await orm(tx).select().from(surveys).where(eq(surveys.id, req.params.id));
        if (!s) throw notFound('Survey');
        if (s.closesOn < today) throw conflict('This survey has closed.');
        const answers = checkAnswers(s.questions as Question[], req.body.answers);
        const [dup] = await orm(tx).select({ id: surveyResponses.id }).from(surveyResponses).where(and(eq(surveyResponses.surveyId, s.id), eq(surveyResponses.userId, authOf(req).userId)));
        if (dup) throw conflict('You have already answered this survey.');
        await orm(tx).insert(surveyResponses).values({ schoolId: schoolOf(req), surveyId: s.id, userId: authOf(req).userId, answers });
      });
      return reply.status(201).send({ ok: true });
    });

  // Scholarship
  app.get('/parent/children/:id/scholarship', { schema: { tags, summary: 'Scholarship applications for my child', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return orm(tx).select({ id: scholarshipApplications.id, scheme: scholarshipApplications.scheme, status: scholarshipApplications.status, discountPercent: scholarshipApplications.discountPercent,
        decisionNote: scholarshipApplications.decisionNote, createdAt: scholarshipApplications.createdAt }).from(scholarshipApplications)
        .where(eq(scholarshipApplications.studentId, req.params.id)).orderBy(desc(scholarshipApplications.createdAt));
    }));

  app.post('/parent/children/:id/scholarship', { schema: { tags, summary: 'Apply for a scholarship or fee concession', params: child, body: z.object({
    scheme: z.string().trim().min(3).max(80), reason: z.string().trim().min(10).max(1000) }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const [open] = await orm(tx).select({ id: scholarshipApplications.id }).from(scholarshipApplications)
        .where(and(eq(scholarshipApplications.studentId, req.params.id), eq(scholarshipApplications.status, 'applied')));
      if (open) throw conflict('An application for this child is already waiting for a decision.');
      return (await orm(tx).insert(scholarshipApplications).values({ schoolId: schoolOf(req), studentId: req.params.id, appliedBy: authOf(req).userId, ...req.body }).returning())[0]!;
    });
    return reply.status(201).send({ id: row.id, status: row.status });
  });

  // School store
  app.get('/parent/store', { schema: { tags, summary: 'Items I can order from the school store' } },
    async (req) => withTenant(req, async (tx) => {
      const items = await orm(tx).select({ id: storeItems.id, name: storeItems.name, unit: storeItems.unit, pricePaise: storeItems.pricePaise, stock: storeItems.stock, sellable: storeItems.sellable })
        .from(storeItems).where(eq(storeItems.sellable, true)).orderBy(asc(storeItems.name));
      return items.filter((i) => sellable(i) && i.stock > 0).map(({ sellable: _s, ...i }) => i);
    }));

  app.get('/parent/children/:id/store-orders', { schema: { tags, summary: 'My orders for this child', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return report(tx, sql`
        select o.id, o.status, o.total_paise as "totalPaise", o.created_at as "createdAt",
          (select json_agg(json_build_object('name', i.name, 'qty', l.qty, 'pricePaise', l.price_paise) order by i.name) from store_order_lines l join store_items i on i.id = l.item_id where l.order_id = o.id) as lines
        from store_orders o where o.student_id = ${req.params.id} order by o.created_at desc limit 30`);
    }));

  app.post('/parent/children/:id/store-orders', { schema: { tags, summary: 'Order from the school store; pay at the counter when you collect', params: child, body: z.object({
    lines: z.array(z.object({ itemId: uuid, qty: z.number().int().min(1).max(20) })).min(1).max(15) }) } },
  async (req, reply) => {
    const out = await withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const ids = req.body.lines.map((l) => l.itemId);
      if (new Set(ids).size !== ids.length) throw badRequest('List each item once.');
      const items = await orm(tx).select().from(storeItems).where(inArray(storeItems.id, ids));
      if (items.length !== ids.length) throw notFound('Item');
      let total = 0;
      for (const l of req.body.lines) {
        const i = items.find((x) => x.id === l.itemId)!;
        if (!sellable(i)) throw badRequest(`${i.name} cannot be ordered here.`);
        if (i.stock < l.qty) throw badRequest(`Only ${i.stock} ${i.unit} of ${i.name} left.`);
        total += i.pricePaise! * l.qty;
      }
      const [o] = await orm(tx).insert(storeOrders).values({ schoolId: schoolOf(req), studentId: req.params.id, placedBy: authOf(req).userId, totalPaise: total }).returning();
      await orm(tx).insert(storeOrderLines).values(req.body.lines.map((l) => ({ schoolId: schoolOf(req), orderId: o!.id, itemId: l.itemId, qty: l.qty, pricePaise: items.find((x) => x.id === l.itemId)!.pricePaise! })));
      return { id: o!.id, totalPaise: total, status: o!.status };
    });
    return reply.status(201).send(out);
  });

  app.post('/parent/store-orders/:id/cancel', { schema: { tags, summary: 'Cancel an order the store has not packed yet', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [o] = await orm(tx).update(storeOrders).set({ status: 'cancelled' })
        .where(and(eq(storeOrders.id, req.params.id), eq(storeOrders.placedBy, authOf(req).userId), eq(storeOrders.status, 'placed'))).returning({ id: storeOrders.id });
      if (!o) throw notFound('Order that can still be cancelled');
      return { ok: true };
    }));

  // Flashcards
  const classOf = async (tx: Tx, studentId: string) => (await orm(tx).select({ classId: students.classId }).from(students).where(eq(students.id, studentId)))[0]!.classId;

  app.get('/parent/children/:id/flashcards', { schema: { tags, summary: 'Subjects with cards, weakest marks first', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const today = await todayOf(tx, schoolOf(req));
      const classId = await classOf(tx, req.params.id);
      const rows = await report<{ subject: string; cards: number; due: number; average: string | null }>(tx, sql`
        select f.subject, count(*)::int as cards,
          count(*) filter (where p.card_id is null or p.due_on <= ${today}::date)::int as due,
          (select round(avg(100.0 * m.marks / ep.max_marks), 1) from exam_marks m join exam_papers ep on ep.id = m.paper_id join exams e on e.id = ep.exam_id
             where m.student_id = ${req.params.id} and e.status = 'published' and not m.absent and lower(ep.subject) = lower(f.subject)) as average
        from flashcards f left join flashcard_progress p on p.card_id = f.id and p.student_id = ${req.params.id}
        where f.class_id = ${classId} group by f.subject`);
      return rows.map((r) => ({ subject: r.subject, cards: r.cards, due: r.due, averagePercent: r.average === null ? null : Number(r.average) }))
        .sort((a, b) => (a.averagePercent ?? 101) - (b.averagePercent ?? 101) || a.subject.localeCompare(b.subject));
    }));

  app.get('/parent/children/:id/flashcards/today', { schema: { tags, summary: 'Cards to practise today: those that are due, then new ones', params: child, querystring: z.object({ subject: z.string().trim().max(60).optional() }) } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const today = await todayOf(tx, schoolOf(req));
      const classId = await classOf(tx, req.params.id);
      const sub = req.query.subject ? sql`and lower(f.subject) = lower(${req.query.subject})` : sql``;
      const due = await report<{ id: string; subject: string; front: string; back: string }>(tx, sql`
        select f.id, f.subject, f.front, f.back from flashcards f join flashcard_progress p on p.card_id = f.id and p.student_id = ${req.params.id}
        where f.class_id = ${classId} and p.due_on <= ${today}::date ${sub} order by p.due_on, f.id limit 30`);
      const fresh = await report<{ id: string; subject: string; front: string; back: string }>(tx, sql`
        select f.id, f.subject, f.front, f.back from flashcards f left join flashcard_progress p on p.card_id = f.id and p.student_id = ${req.params.id}
        where f.class_id = ${classId} and p.card_id is null ${sub} order by f.created_at, f.id limit ${NEW_PER_DAY}`);
      return { cards: [...due, ...fresh] };
    }));

  app.post('/parent/children/:id/flashcards/:cardId/review', { schema: { tags, summary: 'Mark a card known or not; it comes back sooner when it was hard', params: child.extend({ cardId: uuid }), body: z.object({ known: z.boolean() }) } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const today = await todayOf(tx, schoolOf(req));
      const classId = await classOf(tx, req.params.id);
      const [card] = await orm(tx).select({ id: flashcards.id }).from(flashcards).where(and(eq(flashcards.id, req.params.cardId), eq(flashcards.classId, classId)));
      if (!card) throw notFound('Flashcard');
      const [cur] = await orm(tx).select({ box: flashcardProgress.box }).from(flashcardProgress).where(and(eq(flashcardProgress.studentId, req.params.id), eq(flashcardProgress.cardId, card.id)));
      const box = nextBox(cur?.box ?? 1, req.body.known);
      const dueOn = addDays(today, dueInDays(box));
      await orm(tx).insert(flashcardProgress).values({ schoolId: schoolOf(req), studentId: req.params.id, cardId: card.id, box, dueOn })
        .onConflictDoUpdate({ target: [flashcardProgress.studentId, flashcardProgress.cardId], set: { box, dueOn } });
      return { box, dueOn };
    }));

  // E-books
  app.get('/parent/children/:id/ebooks', { schema: { tags, summary: 'E-books for my child\'s class', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const classId = await classOf(tx, req.params.id);
      return orm(tx).select({ id: ebooks.id, subject: ebooks.subject, title: ebooks.title, url: ebooks.url }).from(ebooks)
        .where(sql`(${ebooks.classId} is null or ${ebooks.classId} = ${classId})`).orderBy(asc(ebooks.subject), asc(ebooks.title)).limit(200);
    }));
};

function describeCareer(top: Area[], scores: Record<Area, number>) {
  return {
    scores: (Object.keys(CAREER_AREAS) as Area[]).map((a) => ({ area: a, label: CAREER_AREAS[a].label, score: scores[a], outOf: 12 })),
    top: top.map((a) => ({ area: a, label: CAREER_AREAS[a].label, streams: CAREER_AREAS[a].streams })),
    note: 'This is a guide for a conversation at home and with the school counsellor. It does not decide anything.',
  };
}

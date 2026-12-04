import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { conflict, forbidden, notFound } from '../../core/errors.js';
import { orm, report } from '../../core/orm.js';
import { audit, isoDate, todayIn } from '../../core/util.js';
import { colourOf, dateText, factBox, letterhead, line, buildPdf, MUTED, table } from '../../core/pdfdesign.js';
import { complianceItems, feedbackEntries, students, users } from '../../db/schema.js';
import { getSettings } from '../settings/settings.service.js';
import { schoolHead, withLogo } from '../schools/branding.js';
import { CPD_TARGET_HOURS } from '../hr/hrdesk.routes.js';

const uuid = z.string().uuid();
const CATEGORIES = ['teaching', 'fees', 'transport', 'canteen', 'safety', 'communication', 'other'] as const;
const money = (paise: number) => `Rs ${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

const tzOf = async (tx: Tx, schoolId: string) => (await getSettings(tx, schoolId, ['school.timezone']))['school.timezone'];

export const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// ── Sentiment: plain rules, no AI. A rating gives the base; words in the comment nudge it. ──
const NEGATIVE = ['late', 'delay', 'dirty', 'rude', 'unsafe', 'broken', 'poor', 'bad', 'complain', 'worst', 'unhappy', 'bullying', 'overcharg', 'not working', 'ignored', 'pending'];
const POSITIVE = ['good', 'great', 'excellent', 'thank', 'happy', 'helpful', 'clean', 'safe', 'best', 'improved', 'caring', 'prompt'];

export function sentimentOf(rating: number, text: string): 'positive' | 'neutral' | 'negative' {
  const t = text.toLowerCase();
  const hits = (words: string[]) => words.filter((w) => t.includes(w)).length;
  const score = rating - 3 + Math.min(hits(POSITIVE), 2) - Math.min(hits(NEGATIVE), 2);
  return score >= 1 ? 'positive' : score <= -1 ? 'negative' : 'neutral';
}

export async function recordFeedback(tx: Tx, schoolId: string, v: { source: 'parent' | 'staff'; studentId?: string | null; category: (typeof CATEGORIES)[number]; rating: number; body: string; createdBy: string }) {
  const [row] = await orm(tx).insert(feedbackEntries).values({
    schoolId, source: v.source, studentId: v.studentId ?? null, category: v.category, rating: v.rating, body: v.body,
    sentiment: sentimentOf(v.rating, v.body), createdBy: v.createdBy,
  }).returning();
  return row!;
}

async function sentiment(tx: Tx, today: string, tz: string, days: number) {
  const from = addDays(today, -(days - 1));
  const prevFrom = addDays(from, -days);
  const day = sql`(created_at at time zone ${tz})::date`;
  const rows = await report<{ category: string; sentiment: string; rating: number; period: string }>(tx, sql`
    select category, sentiment, rating::int as rating,
           case when ${day} >= ${from}::date then 'now' else 'before' end as period
    from feedback_entries where ${day} >= ${prevFrom}::date and ${day} <= ${today}::date`);
  const now = rows.filter((r) => r.period === 'now');
  const before = rows.filter((r) => r.period === 'before');
  const avg = (r: { rating: number }[]) => (r.length ? Math.round((10 * r.reduce((s, x) => s + x.rating, 0)) / r.length) / 10 : null);
  const share = (r: { sentiment: string }[], s: string) => (r.length ? Math.round((100 * r.filter((x) => x.sentiment === s).length) / r.length) : 0);
  const byCategory = CATEGORIES.map((c) => {
    const mine = now.filter((r) => r.category === c);
    return { category: c, count: mine.length, averageRating: avg(mine), negativePercent: share(mine, 'negative') };
  }).filter((c) => c.count > 0).sort((a, b) => b.negativePercent - a.negativePercent || b.count - a.count);
  const recent = await orm(tx).select({ id: feedbackEntries.id, category: feedbackEntries.category, rating: feedbackEntries.rating, body: feedbackEntries.body, createdAt: feedbackEntries.createdAt, source: feedbackEntries.source })
    .from(feedbackEntries).where(and(eq(feedbackEntries.sentiment, 'negative'), sql`${day} >= ${from}::date`)).orderBy(desc(feedbackEntries.createdAt)).limit(5);
  const a = avg(now), b = avg(before);
  return {
    days, from, to: today, total: now.length, averageRating: a,
    change: a !== null && b !== null ? Math.round((a - b) * 10) / 10 : null,
    split: { positive: share(now, 'positive'), neutral: share(now, 'neutral'), negative: share(now, 'negative') },
    byCategory, recentNegative: recent,
  };
}

// ── Compliance ──
type Status = 'done' | 'overdue' | 'soon' | 'upcoming';
const statusOf = (due: string, done: string | null, today: string): Status => (done ? 'done' : due < today ? 'overdue' : due <= addDays(today, 30) ? 'soon' : 'upcoming');

async function compliance(tx: Tx, today: string) {
  const rows = await orm(tx).select().from(complianceItems).orderBy(asc(complianceItems.dueOn), asc(complianceItems.id));
  const items = rows.map((r) => ({ ...r, status: statusOf(r.dueOn, r.doneOn, today) }));
  const count = (s: Status) => items.filter((i) => i.status === s).length;

  // Signals the school already records, so nobody has to tick them by hand.
  const [sig] = await report<{ expiredDocs: number; docsSoon: number; openOldTickets: number; openIncidents: number; staff: number; cpdOk: number }>(tx, sql`
    select
      (select count(*)::int from staff_documents where expires_on < ${today}::date) as expired_docs,
      (select count(*)::int from staff_documents where expires_on >= ${today}::date and expires_on <= ${addDays(today, 30)}::date) as docs_soon,
      (select count(*)::int from maintenance_tickets where status = 'open' and created_at < now() - interval '14 days') as open_old_tickets,
      (select count(*)::int from exam_incidents where status <> 'decided') as open_incidents,
      (select count(*)::int from users u where u.status = 'active' and not u.is_platform_admin and not exists (select 1 from guardians g where g.user_id = u.id)) as staff,
      (select count(*)::int from (select user_id from training_records where status = 'done' group by user_id having sum(hours) >= ${CPD_TARGET_HOURS}) t) as cpd_ok`);
  const s = sig!;
  const signals = [
    { key: 'staff_docs_expired', label: 'Staff documents expired', count: s.expiredDocs, bad: s.expiredDocs > 0 },
    { key: 'staff_docs_soon', label: 'Staff documents expiring in 30 days', count: s.docsSoon, bad: false },
    { key: 'cpd_behind', label: `Staff below ${CPD_TARGET_HOURS} CPD hours`, count: Math.max(0, s.staff - s.cpdOk), bad: s.staff - s.cpdOk > 0 },
    { key: 'old_tickets', label: 'Maintenance tickets open over 14 days', count: s.openOldTickets, bad: s.openOldTickets > 0 },
    { key: 'open_incidents', label: 'Exam incidents without a decision', count: s.openIncidents, bad: s.openIncidents > 0 },
  ];
  const percent = items.length ? Math.round((100 * count('done')) / items.length) : null;
  return { today, percentDone: percent, done: count('done'), overdue: count('overdue'), soon: count('soon'), upcoming: count('upcoming'), items, signals };
}

async function money_(tx: Tx, today: string, tz: string) {
  const monthStart = `${today.slice(0, 8)}01`;
  const [m] = await report<{ outstanding: number; collected: number; defaulters: number }>(tx, sql`
    select
      coalesce((select sum(subtotal_paise + late_fee_paise - discount_paise - paid_paise) from invoices where status in ('due','partial','overdue')), 0)::bigint as outstanding,
      coalesce((select sum(amount_paise) from payments where (paid_at at time zone ${tz})::date >= ${monthStart}::date), 0)::bigint as collected,
      (select count(distinct student_id)::int from invoices where status = 'overdue') as defaulters`);
  return { outstandingPaise: Number(m!.outstanding), collectedThisMonthPaise: Number(m!.collected), defaulters: m!.defaulters };
}

async function board(tx: Tx, schoolId: string) {
  const tz = await tzOf(tx, schoolId);
  const today = todayIn(tz);
  const [kids] = await report<{ active: number; present: number; marked: number }>(tx, sql`
    select (select count(*)::int from students where status = 'active') as active,
           (select count(*) filter (where status in ('P','L','H'))::int from attendance where date between ${addDays(today, -29)}::date and ${today}::date) as present,
           (select count(*)::int from attendance where date between ${addDays(today, -29)}::date and ${today}::date) as marked`);
  const [ops] = await report<{ tickets: number; incidents: number }>(tx, sql`
    select (select count(*)::int from maintenance_tickets where status = 'open') as tickets,
           (select count(*)::int from exam_incidents where status <> 'decided') as incidents`);
  const [c, sent, fees] = await Promise.all([compliance(tx, today), sentiment(tx, today, tz, 30), money_(tx, today, tz)]);
  return {
    today,
    students: { active: kids!.active, attendancePercent: kids!.marked ? Math.round((1000 * kids!.present) / kids!.marked) / 10 : null },
    fees, compliance: { percentDone: c.percentDone, overdue: c.overdue, soon: c.soon, signals: c.signals },
    sentiment: { total: sent.total, averageRating: sent.averageRating, change: sent.change, split: sent.split, worstCategory: sent.byCategory[0] ?? null },
    operations: { openTickets: ops!.tickets, openIncidents: ops!.incidents },
  };
}

export const leaderRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Leadership'];
  const read = requirePerm('leader.read');
  const manage = requirePerm('compliance.manage');

  app.get('/leader/compliance', { preHandler: read, schema: { tags, summary: 'Compliance tracker with the signals the school already records' } },
    async (req) => withTenant(req, async (tx) => compliance(tx, todayIn(await tzOf(tx, schoolOf(req))))));

  app.post('/leader/compliance', { preHandler: manage, schema: { tags, summary: 'Add a compliance item', body: z.object({
    title: z.string().trim().min(3).max(120), category: z.enum(['safety', 'statutory', 'academic', 'hr', 'finance']), dueOn: isoDate,
    owner: z.string().trim().max(80).default(''), note: z.string().trim().max(300).default('') }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => (await orm(tx).insert(complianceItems).values({ schoolId: schoolOf(req), ...req.body }).returning())[0]!);
    return reply.status(201).send(row);
  });

  app.post('/leader/compliance/:id/done', { preHandler: manage, schema: { tags, summary: 'Tick an item off', params: z.object({ id: uuid }) } },
    async (req) => withTenant(req, async (tx) => {
      const today = todayIn(await tzOf(tx, schoolOf(req)));
      const [cur] = await orm(tx).select({ doneOn: complianceItems.doneOn }).from(complianceItems).where(eq(complianceItems.id, req.params.id));
      if (!cur) throw notFound('Compliance item');
      if (cur.doneOn) throw conflict('This item is already done.');
      await orm(tx).update(complianceItems).set({ doneOn: today }).where(eq(complianceItems.id, req.params.id));
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'compliance.done', entity: 'compliance_item', entityId: req.params.id });
      return { ok: true, doneOn: today };
    }));

  app.post('/leader/feedback', { preHandler: manage, schema: { tags, summary: 'Log feedback heard at the front desk, on a call or at a meeting', body: z.object({
    category: z.enum(CATEGORIES), rating: z.number().int().min(1).max(5), body: z.string().trim().max(500).default(''), studentId: uuid.optional() }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => {
      if (req.body.studentId && !(await orm(tx).select({ id: students.id }).from(students).where(eq(students.id, req.body.studentId)))[0]) throw notFound('Student');
      return recordFeedback(tx, schoolOf(req), { source: 'staff', ...req.body, createdBy: authOf(req).userId });
    });
    return reply.status(201).send(row);
  });

  app.get('/leader/sentiment', { preHandler: read, schema: { tags, summary: 'How parents feel: ratings and comments by area, against the period before',
    querystring: z.object({ days: z.coerce.number().int().min(7).max(180).default(30) }) } },
  async (req) => withTenant(req, async (tx) => {
    const tz = await tzOf(tx, schoolOf(req));
    return sentiment(tx, todayIn(tz), tz, req.query.days);
  }));

  app.get('/leader/board', { preHandler: read, schema: { tags, summary: 'Numbers for the board pack; add format=pdf for the watermarked PDF', querystring: z.object({ format: z.enum(['json', 'pdf']).default('json') }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const out = await withTenant(req, async (tx) => {
        const data = await board(tx, schoolId);
        if (req.query.format === 'json') return { data, head: null, who: '' };
        const [me] = await orm(tx).select({ name: users.name }).from(users).where(eq(users.id, authOf(req).userId));
        await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'leader.board_pack_printed', entity: 'school', entityId: schoolId });
        return { data, head: await schoolHead(tx, schoolId), who: me?.name ?? 'Board member' };
      });
      if (!out.head) return out.data;
      await withLogo(app.deps.db, app.deps.config, out.head);
      const pdf = await boardPdf(out.data, out.head, out.who);
      return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', 'inline; filename="board-pack.pdf"').send(pdf);
    });
};

type Board = Awaited<ReturnType<typeof board>>;

/** A4 board pack. Every page carries a diagonal watermark naming who printed it and when, so a leaked copy can be traced. */
function boardPdf(d: Board, head: Awaited<ReturnType<typeof schoolHead>>, who: string) {
  const M = 44;
  const brand = colourOf(head.brand);
  const mark = `CONFIDENTIAL - BOARD USE ONLY - ${who} - ${dateText(d.today)}`;
  return buildPdf({ size: 'A4', margin: M, info: { Title: 'Board pack', Author: head.name } }, (doc) => {
    const watermark = () => {
      doc.save();
      doc.rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] });
      doc.font('Helvetica-Bold').fontSize(22).fillColor('#E5E7EB').opacity(0.55);
      doc.text(mark, 0, doc.page.height / 2 - 12, { width: doc.page.width, align: 'center', lineBreak: false });
      doc.restore();
    };
    doc.on('pageAdded', watermark);
    watermark();

    const W = doc.page.width - M * 2;
    let y = letterhead(doc, { ...head, brand }, 'BOARD PACK', dateText(d.today), M);
    const heading = (t: string) => { line(doc, t, M, y, W, { size: 12, bold: true }); y += 20; };

    heading('Students');
    y = factBox(doc, [['Active students', String(d.students.active)], ['Attendance, last 30 days', d.students.attendancePercent === null ? '-' : `${d.students.attendancePercent}%`]], M, y, W, brand, 2) + 16;

    heading('Fees');
    y = factBox(doc, [['Collected this month', money(d.fees.collectedThisMonthPaise)], ['Outstanding', money(d.fees.outstandingPaise)], ['Families overdue', String(d.fees.defaulters)]], M, y, W, brand, 3) + 16;

    heading('Compliance');
    y = factBox(doc, [['Items done', d.compliance.percentDone === null ? '-' : `${d.compliance.percentDone}%`], ['Overdue', String(d.compliance.overdue)], ['Due in 30 days', String(d.compliance.soon)]], M, y, W, brand, 3) + 8;
    y = table(doc, [{ label: 'Signal', width: 80 }, { label: 'Count', width: 20, align: 'right' }], d.compliance.signals.map((s) => [s.label, String(s.count)]), M, y, W, { brand, size: 9 }) + 16;

    heading('Parent sentiment, last 30 days');
    y = factBox(doc, [
      ['Responses', String(d.sentiment.total)], ['Average rating', d.sentiment.averageRating === null ? '-' : `${d.sentiment.averageRating} / 5`],
      ['Positive / negative', `${d.sentiment.split.positive}% / ${d.sentiment.split.negative}%`],
    ], M, y, W, brand, 3) + 6;
    if (d.sentiment.worstCategory) line(doc, `Most concern: ${d.sentiment.worstCategory.category} (${d.sentiment.worstCategory.negativePercent}% negative)`, M, y, W, { size: 9, color: MUTED });
    y += 22;

    heading('Operations');
    factBox(doc, [['Open maintenance tickets', String(d.operations.openTickets)], ['Exam incidents without a decision', String(d.operations.openIncidents)]], M, y, W, brand, 2);
  }, { note: 'Confidential - for the board only - Powered by VidyaOS', margin: M, pageNumbers: true });
}

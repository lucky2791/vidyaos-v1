import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, notFound } from '../../core/errors.js';
import { addDays, audit, isoDate, todayIn, toCsv } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { getInvoice } from '../fees/fees.service.js';
import { checkReversal, reversePayment } from './reversal.js';
import { needsApproval, requestApproval, rupeeText } from './controls.js';
import { dayBook, totalsOf } from './books.js';
import { and, asc, between, desc, eq, isNull, sql } from 'drizzle-orm';
import { orm, report } from '../../core/orm.js';
import { accountEntries, classes, payments, sections, students, users } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
const method = z.enum(['cash', 'cheque', 'upi', 'bank_transfer', 'card', 'netbanking']);
const format = z.enum(['json', 'csv']).default('json');
const range = z.object({ from: isoDate.optional(), to: isoDate.optional(), format });

function csv(reply: FastifyReply, name: string, rows: Record<string, unknown>[], columns: [string, string][]) {
  return reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${name}.csv"`)
    .send(toCsv(rows, columns.map(([key, label]) => ({ key, label }))));
}
const rupees = (paise: number) => paise / 100;

/** The school's time zone, today there, and the asked dates (this month by default). */
async function period(tx: Tx, req: FastifyRequest, q: { from?: string; to?: string }) {
  const s = await getSettings(tx, schoolOf(req), ['school.timezone']);
  const tz = s['school.timezone'] as string;
  const today = todayIn(tz);
  const to = q.to ?? today;
  const from = q.from ?? `${to.slice(0, 8)}01`;
  if (from > to) throw badRequest('The "from" date is after the "to" date.');
  return { tz, today, from, to };
}

export const accountsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Accounts'];
  const reports = requirePerm('reports.read');
  const write = requirePerm('fees.write');

  // ── Take a payment back ───────────────────────────────────────────────────
  app.post('/fees/payments/:id/reverse', {
    preHandler: write,
    schema: {
      tags, summary: 'Reverse a payment: wrong entry, bounced cheque or refund', params: id,
      body: z.object({
        kind: z.enum(['mistake', 'bounced', 'refunded']), reason: z.string().trim().min(3).max(200),
        refundMethod: method.optional(), refundReference: z.string().trim().max(80).optional(),
      }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const userId = authOf(req).userId;
    return withTenant(req, async (tx) => {
      if (await needsApproval(tx, req, 'reversal')) {
        const [p] = await orm(tx).select({
          gateway: payments.gateway, method: payments.method, amountPaise: payments.amountPaise, receiptNo: payments.receiptNo, invoiceId: payments.invoiceId,
          student: sql<string>`trim(${students.firstName} || ' ' || ${students.lastName})`,
        }).from(payments).innerJoin(students, eq(students.id, payments.studentId)).where(eq(payments.id, req.params.id));
        if (!p) throw notFound('Payment');
        checkReversal(p, req.body);
        await requestApproval(tx, req, 'reversal', req.params.id, req.body, `Reverse ${p.receiptNo} (${rupeeText(p.amountPaise)}, ${p.student}): ${req.body.reason}`);
        return { pending: true, invoice: await getInvoice(tx, p.invoiceId) };
      }
      const r = await reversePayment(tx, schoolId, { paymentId: req.params.id, userId, ...req.body });
      await audit(tx, req, { schoolId, userId, action: 'payment.reversed', entity: 'payment', entityId: req.params.id, meta: { ...req.body, receiptNo: r.receiptNo, amountPaise: r.amountPaise } });
      return { invoice: await getInvoice(tx, r.invoiceId) };
    });
  });

  // ── Expenses and other income ─────────────────────────────────────────────
  app.get('/accounts/entries', {
    preHandler: requirePerm('reports.read', 'fees.write'),
    schema: { tags, summary: 'Expenses and other income between two dates', querystring: range.extend({ kind: z.enum(['income', 'expense']).optional() }) },
  }, async (req, reply) => {
    const data = await withTenant(req, async (tx) => {
      const p = await period(tx, req, req.query);
      const q = orm(tx);
      const items = await q.select({
        id: accountEntries.id, kind: accountEntries.kind, voucherNo: accountEntries.voucherNo, entryDate: accountEntries.entryDate,
        category: accountEntries.category, amountPaise: accountEntries.amountPaise, method: accountEntries.method, party: accountEntries.party,
        reference: accountEntries.reference, note: accountEntries.note, cancelledAt: accountEntries.cancelledAt, cancelReason: accountEntries.cancelReason,
        createdByName: users.name,
      }).from(accountEntries).leftJoin(users, eq(users.id, accountEntries.createdBy))
        .where(and(between(accountEntries.entryDate, p.from, p.to), req.query.kind ? eq(accountEntries.kind, req.query.kind) : undefined))
        .orderBy(desc(accountEntries.entryDate), desc(accountEntries.createdAt));
      const live = items.filter((i) => !i.cancelledAt);
      const of = (kind: string) => live.filter((i) => i.kind === kind).reduce((t, i) => t + i.amountPaise, 0);
      const categories = await q.selectDistinct({ kind: accountEntries.kind, category: accountEntries.category }).from(accountEntries).orderBy(asc(accountEntries.category));
      return { from: p.from, to: p.to, incomePaise: of('income'), expensePaise: of('expense'), categories, items };
    });
    if (req.query.format === 'csv') {
      return csv(reply, `entries-${data.from}-to-${data.to}`, data.items.map((i) => ({ ...i, amount: rupees(i.amountPaise), status: i.cancelledAt ? 'cancelled' : '' })), [
        ['entryDate', 'date'], ['voucherNo', 'voucher'], ['kind', 'type'], ['category', 'category'], ['party', 'party'],
        ['method', 'method'], ['reference', 'reference'], ['amount', 'amount_inr'], ['note', 'note'], ['status', 'status'],
      ]);
    }
    return data;
  });

  app.post('/accounts/entries', {
    preHandler: write,
    schema: {
      tags, summary: 'Add an expense or other income',
      body: z.object({
        kind: z.enum(['income', 'expense']), entryDate: isoDate, category: z.string().trim().min(2).max(60),
        amountPaise: z.number().int().min(100).max(1_000_000_000), method,
        party: z.string().trim().max(120).default(''), reference: z.string().trim().max(80).optional(), note: z.string().trim().max(300).optional(),
      }),
    },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const userId = authOf(req).userId;
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      const p = await period(tx, req, {});
      if (b.entryDate > p.today) throw badRequest('The date cannot be in the future.');
      const year = b.entryDate.slice(0, 4);
      const [next] = await report<{ n: number }>(tx, sql`select next_number(${schoolId}, ${`${b.kind}:${year}`}) as n`);
      const n = next!.n;
      const voucherNo = `${b.kind === 'income' ? 'INC' : 'EXP'}-${year}-${String(n).padStart(5, '0')}`;
      const [e] = await orm(tx).insert(accountEntries).values({
        schoolId, kind: b.kind, voucherNo, entryDate: b.entryDate, category: b.category, amountPaise: b.amountPaise, method: b.method,
        party: b.party, reference: b.reference ?? null, note: b.note ?? null, createdBy: userId,
      }).returning({ id: accountEntries.id });
      await audit(tx, req, { schoolId, userId, action: 'account_entry.added', entity: 'account_entry', entityId: e!.id, meta: { voucherNo, kind: b.kind, amountPaise: b.amountPaise } });
      return { id: e!.id, voucherNo };
    });
    return reply.status(201).send(row);
  });

  app.post('/accounts/entries/:id/cancel', {
    preHandler: write,
    schema: { tags, summary: 'Cancel an entry (it stays on record)', params: id, body: z.object({ reason: z.string().trim().min(3).max(200) }) },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const userId = authOf(req).userId;
    return withTenant(req, async (tx) => {
      const [e] = await orm(tx).update(accountEntries).set({ cancelledAt: sql`now()`, cancelledBy: userId, cancelReason: req.body.reason })
        .where(and(eq(accountEntries.id, req.params.id), isNull(accountEntries.cancelledAt))).returning({ voucherNo: accountEntries.voucherNo });
      if (!e) throw notFound('Entry');
      await audit(tx, req, { schoolId, userId, action: 'account_entry.cancelled', entity: 'account_entry', entityId: req.params.id, meta: { voucherNo: e.voucherNo, reason: req.body.reason } });
      return { ok: true };
    });
  });

  // ── Reports ───────────────────────────────────────────────────────────────
  app.get('/reports/day-book', {
    preHandler: reports,
    schema: { tags, summary: 'All money in and out, by day, method, person and ledger (CSV is a voucher list for the accountant)', querystring: range },
  }, async (req, reply) => {
    const data = await withTenant(req, async (tx) => {
      const p = await period(tx, req, req.query);
      const items = await dayBook(tx, p.from, p.to, p.tz);
      return { from: p.from, to: p.to, ...totalsOf(items), items };
    });
    if (req.query.format === 'csv') {
      return csv(reply, `day-book-${data.from}-to-${data.to}`, data.items.map((i) => ({ ...i, voucherType: i.inPaise ? 'Receipt' : 'Payment', in: rupees(i.inPaise), out: rupees(i.outPaise) })), [
        ['date', 'date'], ['voucherType', 'voucher_type'], ['voucherNo', 'voucher_no'], ['type', 'entry'], ['ledger', 'ledger'], ['party', 'party'],
        ['method', 'mode'], ['reference', 'reference'], ['in', 'received_inr'], ['out', 'paid_inr'], ['narration', 'narration'], ['by', 'entered_by'],
      ]);
    }
    return data;
  });

  app.get('/reports/student-ledger', {
    preHandler: reports,
    schema: { tags, summary: 'One student\'s fee statement with a running balance', querystring: z.object({ studentId: z.string().uuid(), format }) },
  }, async (req, reply) => {
    const data = await withTenant(req, async (tx) => {
      const p = await period(tx, req, {});
      const [student] = await orm(tx).select({
        id: students.id, admissionNo: students.admissionNo, firstName: students.firstName, lastName: students.lastName,
        className: classes.name, sectionName: sections.name,
      }).from(students)
        .innerJoin(classes, eq(classes.id, students.classId))
        .innerJoin(sections, eq(sections.id, students.sectionId))
        .where(eq(students.id, req.query.studentId));
      if (!student) throw notFound('Student');
      const rows = await report<{ date: string; particulars: string; ref: string; debitPaise: number; creditPaise: number }>(tx, sql`
        select date, particulars, ref, debit_paise, credit_paise from (
          select i.issue_date as date, 'Fee · ' || i.period_label as particulars, i.number as ref, i.subtotal_paise as debit_paise, 0::bigint as credit_paise, 1 as ord
          from invoices i where i.student_id = ${student.id} and i.status <> 'cancelled'
          union all
          select (i.due_date + 1), 'Late fee · ' || i.period_label, i.number, i.late_fee_paise, 0, 2
          from invoices i where i.student_id = ${student.id} and i.status <> 'cancelled' and i.late_fee_paise > 0
          union all
          select i.issue_date, 'Concession · ' || i.period_label, i.number, 0, i.discount_paise, 3
          from invoices i where i.student_id = ${student.id} and i.status <> 'cancelled' and i.discount_paise > 0
          union all
          select (x.paid_at at time zone ${p.tz})::date, 'Received (' || x.method || ')', x.receipt_no, 0, x.amount_paise, 4
          from (select paid_at, method, receipt_no, amount_paise, student_id from payments
                union all select paid_at, method, receipt_no, amount_paise, student_id from payment_reversals) x
          where x.student_id = ${student.id}
          union all
          select r.reversed_on, 'Reversed (' || r.kind || ')', r.receipt_no, r.amount_paise, 0, 5 from payment_reversals r where r.student_id = ${student.id}
        ) l order by date, ord, ref`);
      let balance = 0;
      const items = rows.map((r) => ({ ...r, balancePaise: (balance += r.debitPaise - r.creditPaise) }));
      const debit = items.reduce((t, r) => t + r.debitPaise, 0);
      const credit = items.reduce((t, r) => t + r.creditPaise, 0);
      return { student, debitPaise: debit, creditPaise: credit, balancePaise: debit - credit, items };
    });
    if (req.query.format === 'csv') {
      return csv(reply, `statement-${data.student.admissionNo}`, data.items.map((i) => ({ ...i, debit: rupees(i.debitPaise), credit: rupees(i.creditPaise), balance: rupees(i.balancePaise) })), [
        ['date', 'date'], ['particulars', 'particulars'], ['ref', 'reference'], ['debit', 'billed_inr'], ['credit', 'credited_inr'], ['balance', 'balance_inr'],
      ]);
    }
    return data;
  });

  app.get('/reports/fee-heads', {
    preHandler: reports,
    schema: { tags, summary: 'Amount billed under each fee head, for bills issued between two dates', querystring: range },
  }, async (req, reply) => {
    const data = await withTenant(req, async (tx) => {
      const p = await period(tx, req, req.query);
      const items = await report<{ head: string; invoices: number; billedPaise: number }>(tx, sql`
        select coalesce(h.name, l.description) as head, count(distinct i.id)::int as invoices, sum(l.amount_paise)::bigint as billed_paise
        from invoice_lines l join invoices i on i.id = l.invoice_id left join fee_heads h on h.id = l.fee_head_id
        where i.status <> 'cancelled' and i.issue_date between ${p.from} and ${p.to}
        group by 1 order by 3 desc`);
      const [t] = await report<{ billed: number; lateFee: number; discount: number; paid: number }>(tx, sql`
        select coalesce(sum(subtotal_paise), 0)::bigint as billed, coalesce(sum(late_fee_paise), 0)::bigint as late_fee,
          coalesce(sum(discount_paise), 0)::bigint as discount, coalesce(sum(paid_paise), 0)::bigint as paid
        from invoices where status <> 'cancelled' and issue_date between ${p.from} and ${p.to}`);
      const net = t!.billed + t!.lateFee - t!.discount;
      return { from: p.from, to: p.to, billedPaise: t!.billed, lateFeePaise: t!.lateFee, discountPaise: t!.discount, paidPaise: t!.paid, balancePaise: net - t!.paid, items };
    });
    if (req.query.format === 'csv') {
      return csv(reply, `fee-heads-${data.from}-to-${data.to}`, data.items.map((i) => ({ ...i, billed: rupees(i.billedPaise) })), [['head', 'fee_head'], ['invoices', 'invoices'], ['billed', 'billed_inr']]);
    }
    return data;
  });

  app.get('/reports/ageing', {
    preHandler: reports,
    schema: { tags, summary: 'Unpaid fees by how many days past the due date', querystring: z.object({ classId: z.string().uuid().optional(), format }) },
  }, async (req, reply) => {
    const data = await withTenant(req, async (tx) => {
      const p = await period(tx, req, {});
      const d = (n: number) => addDays(p.today, -n);
      const due = sql`i.subtotal_paise + i.late_fee_paise - i.discount_paise - i.paid_paise`;
      const items = await report<{ className: string; students: number; notDuePaise: number; d30Paise: number; d60Paise: number; d90Paise: number; olderPaise: number; totalPaise: number }>(tx, sql`
        select c.name as class_name, count(distinct st.id)::int as students,
          coalesce(sum(${due}) filter (where i.due_date >= ${p.today}), 0)::bigint as not_due_paise,
          coalesce(sum(${due}) filter (where i.due_date < ${p.today} and i.due_date >= ${d(30)}), 0)::bigint as d30_paise,
          coalesce(sum(${due}) filter (where i.due_date < ${d(30)} and i.due_date >= ${d(60)}), 0)::bigint as d60_paise,
          coalesce(sum(${due}) filter (where i.due_date < ${d(60)} and i.due_date >= ${d(90)}), 0)::bigint as d90_paise,
          coalesce(sum(${due}) filter (where i.due_date < ${d(90)}), 0)::bigint as older_paise,
          coalesce(sum(${due}), 0)::bigint as total_paise
        from invoices i join students st on st.id = i.student_id join classes c on c.id = st.class_id
        where i.status in ('due', 'partial', 'overdue') ${req.query.classId ? sql`and st.class_id = ${req.query.classId}` : sql``}
        group by c.id, c.name, c.grade order by c.grade, c.name`);
      const sum = (k: 'notDuePaise' | 'd30Paise' | 'd60Paise' | 'd90Paise' | 'olderPaise' | 'totalPaise') => items.reduce((t, i) => t + i[k], 0);
      return { today: p.today, total: { notDuePaise: sum('notDuePaise'), d30Paise: sum('d30Paise'), d60Paise: sum('d60Paise'), d90Paise: sum('d90Paise'), olderPaise: sum('olderPaise'), totalPaise: sum('totalPaise') }, items };
    });
    if (req.query.format === 'csv') {
      return csv(reply, `ageing-${data.today}`, data.items.map((i) => ({ ...i, notDue: rupees(i.notDuePaise), d30: rupees(i.d30Paise), d60: rupees(i.d60Paise), d90: rupees(i.d90Paise), older: rupees(i.olderPaise), total: rupees(i.totalPaise) })), [
        ['className', 'class'], ['students', 'students'], ['notDue', 'not_yet_due'], ['d30', 'days_1_30'], ['d60', 'days_31_60'], ['d90', 'days_61_90'], ['older', 'over_90'], ['total', 'total_inr'],
      ]);
    }
    return data;
  });

  app.get('/reports/adjustments', {
    preHandler: reports,
    schema: { tags, summary: 'Concessions, late fees and cancelled bills (by bill date) and reversed payments (by reversal date)', querystring: range },
  }, async (req, reply) => {
    const data = await withTenant(req, async (tx) => {
      const p = await period(tx, req, req.query);
      const who = sql`i.number as ref, trim(st.first_name || ' ' || st.last_name) as student, st.admission_no`;
      const reason = (action: string) => sql`left join lateral (select a.meta->>'reason' as reason, u.name from audit_log a left join users u on u.id = a.user_id
        where a.action = ${action} and a.entity_id = i.id::text order by a.created_at desc limit 1) a on true`;
      const items = await report<{ kind: string; date: string; ref: string; student: string; admissionNo: string; amountPaise: number; reason: string; by: string }>(tx, sql`
        select * from (
          select 'Concession' as kind, i.issue_date as date, ${who}, i.discount_paise as amount_paise, coalesce(a.reason, '') as reason, coalesce(a.name, '') as by
          from invoices i join students st on st.id = i.student_id ${reason('invoice.discounted')}
          where i.status <> 'cancelled' and i.discount_paise > 0 and i.issue_date between ${p.from} and ${p.to}
          union all
          select 'Late fee', i.issue_date, ${who}, i.late_fee_paise, '', ''
          from invoices i join students st on st.id = i.student_id
          where i.status <> 'cancelled' and i.late_fee_paise > 0 and i.issue_date between ${p.from} and ${p.to}
          union all
          select 'Cancelled bill', i.issue_date, ${who}, i.subtotal_paise + i.late_fee_paise - i.discount_paise, coalesce(a.reason, ''), coalesce(a.name, '')
          from invoices i join students st on st.id = i.student_id ${reason('invoice.cancelled')}
          where i.status = 'cancelled' and i.issue_date between ${p.from} and ${p.to}
          union all
          select 'Reversed payment', r.reversed_on, r.receipt_no, trim(st.first_name || ' ' || st.last_name), st.admission_no, r.amount_paise, r.kind || ': ' || r.reason, coalesce(u.name, '')
          from payment_reversals r join students st on st.id = r.student_id left join users u on u.id = r.reversed_by
          where r.reversed_on between ${p.from} and ${p.to}
        ) x order by date desc, kind, ref`);
      const totals = ['Concession', 'Late fee', 'Cancelled bill', 'Reversed payment'].map((kind) => {
        const of = items.filter((i) => i.kind === kind);
        return { kind, count: of.length, amountPaise: of.reduce((t, i) => t + i.amountPaise, 0) };
      });
      return { from: p.from, to: p.to, totals, items };
    });
    if (req.query.format === 'csv') {
      return csv(reply, `adjustments-${data.from}-to-${data.to}`, data.items.map((i) => ({ ...i, amount: rupees(i.amountPaise) })), [
        ['date', 'date'], ['kind', 'type'], ['ref', 'reference'], ['student', 'student'], ['admissionNo', 'admission_no'], ['amount', 'amount_inr'], ['reason', 'reason'], ['by', 'by'],
      ]);
    }
    return data;
  });
};

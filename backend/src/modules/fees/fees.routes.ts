import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { assertOwned } from '../../core/ownership.js';
import { academicYears, classes, feeHeads, feeStructures, invoices, payments, sections, students, users } from '../../db/schema.js';
import { audit, isoDate, offsetOf, pageQuery, toCsv } from '../../core/util.js';
import { applyOverdue, assertInvoiceAccess, generateInvoices, getInvoice, recordPayment } from './fees.service.js';
import { loadReceipt, renderReceiptPdf } from './receipt.js';
import { withLogo } from '../schools/branding.js';
import { loadInvoicePdf, renderInvoicePdf } from './invoicepdf.js';
import { getSettings } from '../settings/settings.service.js';
import { needsApproval, requestApproval, rupeeText, setDiscount } from '../accounts/controls.js';
import { and, asc, desc, eq, getTableColumns, gte, ilike, inArray, lt, or, sql } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';

const id = z.object({ id: z.string().uuid() });
const frequency = z.enum(['monthly', 'quarterly', 'annual', 'one_time']);
const headBody = z.object({ name: z.string().min(2).max(60), code: z.string().regex(/^[A-Z0-9_]{2,20}$/), frequency, isActive: z.boolean().default(true) });

const invoiceFilters = z.object({
  q: z.string().max(80).optional(),
  status: z.enum(['due', 'partial', 'paid', 'overdue', 'cancelled', 'open']).optional(),
  classId: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  period: z.string().max(40).optional(),
});

export const feesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Fees'];
  const read = requirePerm('fees.read');
  const write = requirePerm('fees.write');
  const log = (req: any, tx: any, action: string, entity: string, entityId: string | null, meta?: Record<string, unknown>) =>
    audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action, entity, entityId, meta });

  // ── Fee heads ─────────────────────────────────────────────────────────
  app.get('/fees/heads', { preHandler: read, schema: { tags, summary: 'Fee heads' } },
    async (req) => withTenant(req, (tx) => orm(tx).select().from(feeHeads).orderBy(desc(feeHeads.isActive), asc(feeHeads.name))));

  app.post('/fees/heads', { preHandler: write, schema: { tags, summary: 'Add a fee head', body: headBody } }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const [created] = await orm(tx).insert(feeHeads)
        .values({ schoolId, name: req.body.name, code: req.body.code, frequency: req.body.frequency, isActive: req.body.isActive }).returning();
      const h = created!;
      await log(req, tx, 'fee_head.created', 'fee_head', h.id);
      return h;
    });
    return reply.status(201).send(row);
  });

  app.put('/fees/heads/:id', { preHandler: write, schema: { tags, summary: 'Edit a fee head', params: id, body: headBody } },
    async (req) => withTenant(req, async (tx) => {
      const [h] = await orm(tx).update(feeHeads)
        .set({ name: req.body.name, code: req.body.code, frequency: req.body.frequency, isActive: req.body.isActive })
        .where(eq(feeHeads.id, req.params.id)).returning();
      if (!h) throw notFound('Fee head');
      await log(req, tx, 'fee_head.updated', 'fee_head', h.id);
      return h;
    }));

  // ── Fee structure (class × head matrix for the current year) ─────────────
  app.get('/fees/structure', { preHandler: read, schema: { tags, summary: 'Fee structure matrix for the current academic year' } },
    async (req) => withTenant(req, async (tx) => {
      const q = orm(tx);
      const [year] = await q.select({ id: academicYears.id, name: academicYears.name }).from(academicYears).where(eq(academicYears.isCurrent, true));
      if (!year) throw badRequest('Set a current academic year first.');
      const classList = await q.select({ id: classes.id, name: classes.name, grade: classes.grade }).from(classes).orderBy(asc(classes.grade), asc(classes.name));
      const heads = await q.select({ id: feeHeads.id, name: feeHeads.name, code: feeHeads.code, frequency: feeHeads.frequency })
        .from(feeHeads).where(eq(feeHeads.isActive, true)).orderBy(asc(feeHeads.name));
      const amounts = await q.select({ classId: feeStructures.classId, feeHeadId: feeStructures.feeHeadId, amountPaise: feeStructures.amountPaise })
        .from(feeStructures).where(eq(feeStructures.academicYearId, year.id));
      return { year, classes: classList, heads, amounts };
    }));

  app.put('/fees/structure', {
    preHandler: write,
    schema: {
      tags, summary: 'Save fee structure amounts (0 removes an entry)',
      body: z.object({ items: z.array(z.object({ classId: z.string().uuid(), feeHeadId: z.string().uuid(), amountPaise: z.number().int().min(0).max(10_000_000) })).max(2000) }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      const q = orm(tx);
      const [year] = await q.select({ id: academicYears.id }).from(academicYears).where(eq(academicYears.isCurrent, true));
      if (!year) throw badRequest('Set a current academic year first.');
      await assertOwned(tx, classes, req.body.items.map((i) => i.classId), 'Class');
      await assertOwned(tx, feeHeads, req.body.items.map((i) => i.feeHeadId), 'Fee head');
      for (const it of req.body.items) {
        if (it.amountPaise === 0) {
          await q.delete(feeStructures).where(and(eq(feeStructures.academicYearId, year.id), eq(feeStructures.classId, it.classId), eq(feeStructures.feeHeadId, it.feeHeadId)));
        } else {
          await q.insert(feeStructures).values({ schoolId, academicYearId: year.id, classId: it.classId, feeHeadId: it.feeHeadId, amountPaise: it.amountPaise })
            .onConflictDoUpdate({ target: [feeStructures.academicYearId, feeStructures.classId, feeStructures.feeHeadId], set: { amountPaise: it.amountPaise } });
        }
      }
      await log(req, tx, 'fee_structure.saved', 'fee_structure', year.id, { items: req.body.items.length });
      return { saved: req.body.items.length };
    });
  });

  // ── Invoices ──────────────────────────────────────────────────────────
  app.get('/fees/invoices', {
    preHandler: read,
    schema: { tags, summary: 'Invoices with filters (paged); "open" = due, partial or overdue', querystring: pageQuery.merge(invoiceFilters) },
  }, async (req) => withTenant(req, async (tx) => {
    const q = req.query;
    const like = q.q ? `%${q.q}%` : null;
    const where = and(
      q.status === 'open' ? inArray(invoices.status, ['due', 'partial', 'overdue']) : q.status ? eq(invoices.status, q.status) : undefined,
      q.classId ? eq(students.classId, q.classId) : undefined,
      q.sectionId ? eq(students.sectionId, q.sectionId) : undefined,
      q.period ? eq(invoices.periodLabel, q.period) : undefined,
      like ? or(ilike(invoices.number, like), sql`${students.firstName} || ' ' || ${students.lastName} ilike ${like}`, ilike(students.admissionNo, like)) : undefined,
    );
    const total = sql<number>`${invoices.subtotalPaise} + ${invoices.lateFeePaise} - ${invoices.discountPaise}`;
    const counted = q.status === 'cancelled' ? sql`` : sql`filter (where ${invoices.status} <> 'cancelled')`;
    const db = orm(tx);
    const [agg] = await db.select({
      total: sql<number>`count(*)::int`,
      billedPaise: sql<number>`coalesce(sum(${total}) ${counted}, 0)`.mapWith(Number),
      paidPaise: sql<number>`coalesce(sum(${invoices.paidPaise}), 0)`.mapWith(Number),
    }).from(invoices).innerJoin(students, eq(students.id, invoices.studentId)).where(where);
    const items = await db.select({
      id: invoices.id, number: invoices.number, periodLabel: invoices.periodLabel, issueDate: invoices.issueDate, dueDate: invoices.dueDate,
      status: invoices.status, paidPaise: invoices.paidPaise, totalPaise: total.mapWith(Number),
      studentId: students.id, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo,
      className: classes.name, sectionName: sections.name,
    }).from(invoices)
      .innerJoin(students, eq(students.id, invoices.studentId))
      .innerJoin(classes, eq(classes.id, students.classId))
      .innerJoin(sections, eq(sections.id, students.sectionId))
      .where(where)
      .orderBy(desc(invoices.dueDate), asc(classes.grade), asc(sections.name), asc(students.rollNo))
      .limit(q.pageSize).offset(offsetOf(q));
    return { items, total: agg!.total, page: q.page, pageSize: q.pageSize, totals: { billedPaise: agg!.billedPaise, paidPaise: agg!.paidPaise } };
  }));

  app.get('/fees/periods', { preHandler: read, schema: { tags, summary: 'Distinct billing periods (for filters)' } },
    async (req) => withTenant(req, async (tx) => (await orm(tx).select({ periodLabel: invoices.periodLabel }).from(invoices)
      .groupBy(invoices.periodLabel).orderBy(sql`min(${invoices.issueDate}) desc`)).map((r) => r.periodLabel)));

  app.get('/fees/invoices/:id', { schema: { tags, summary: 'Invoice with lines and payments (parents: own children only)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      await assertInvoiceAccess(tx, authOf(req), req.params.id);
      return getInvoice(tx, req.params.id);
    }));

  app.post('/fees/invoices/generate', {
    preHandler: write,
    schema: {
      tags, summary: 'Generate invoices for a billing period from the fee structure',
      body: z.object({ periodLabel: z.string().min(3).max(40), issueDate: isoDate, dueDate: isoDate, frequencies: z.array(frequency).min(1), classIds: z.array(z.string().uuid()).optional() }),
    },
  }, async (req) => {
    if (req.body.dueDate < req.body.issueDate) throw badRequest('Due date must be on or after the issue date.');
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      const r = await generateInvoices(tx, schoolId, req.body);
      await log(req, tx, 'invoices.generated', 'invoice', null, { period: req.body.periodLabel, ...r });
      return r;
    });
  });

  app.post('/fees/invoices/:id/discount', {
    preHandler: write,
    schema: { tags, summary: 'Apply a discount / concession', params: id, body: z.object({ amountPaise: z.number().int().min(0), reason: z.string().min(3).max(200) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const { amountPaise, reason } = req.body;
    if (await needsApproval(tx, req, 'discount')) {
      const [inv] = await orm(tx).select({ ...getTableColumns(invoices), student: sql<string>`trim(${students.firstName} || ' ' || ${students.lastName})` })
        .from(invoices).innerJoin(students, eq(students.id, invoices.studentId)).where(eq(invoices.id, req.params.id));
      if (!inv) throw notFound('Invoice');
      if (inv.status === 'cancelled') throw conflict('This invoice is cancelled.');
      if (amountPaise > inv.subtotalPaise + inv.lateFeePaise - inv.paidPaise) throw badRequest('Discount is more than the unpaid amount.');
      await requestApproval(tx, req, 'discount', inv.id, req.body, `Concession ${rupeeText(amountPaise)} on ${inv.number} (${inv.student}): ${reason}`);
      return { ...(await getInvoice(tx, inv.id)), pending: true };
    }
    await setDiscount(tx, schoolOf(req), req.params.id, amountPaise);
    await log(req, tx, 'invoice.discounted', 'invoice', req.params.id, { amountPaise, reason });
    return getInvoice(tx, req.params.id);
  }));

  app.post('/fees/invoices/:id/cancel', {
    preHandler: write,
    schema: { tags, summary: 'Cancel an unpaid invoice', params: id, body: z.object({ reason: z.string().min(3).max(200) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const q = orm(tx);
    const [inv] = await q.select().from(invoices).where(eq(invoices.id, req.params.id)).for('update');
    if (!inv) throw notFound('Invoice');
    if (inv.paidPaise > 0) throw conflict('Invoices with payments cannot be cancelled. Apply a discount instead.');
    await q.update(invoices).set({ status: 'cancelled' }).where(eq(invoices.id, inv.id));
    await log(req, tx, 'invoice.cancelled', 'invoice', inv.id, { reason: req.body.reason });
    return getInvoice(tx, inv.id);
  }));

  app.post('/fees/invoices/:id/payments', {
    preHandler: requirePerm('fees.collect'),
    schema: {
      tags, summary: 'Record an offline payment at the counter (cash, cheque, UPI, transfer)',
      params: id,
      body: z.object({ amountPaise: z.number().int().min(100), method: z.enum(['cash', 'cheque', 'upi', 'bank_transfer', 'card']), reference: z.string().max(80).optional(), paidAt: z.string().datetime().optional() }),
    },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    if (['cheque', 'bank_transfer'].includes(req.body.method) && !req.body.reference) throw badRequest('Enter the cheque / transaction reference.');
    if (req.body.paidAt && Date.parse(req.body.paidAt) > Date.now() + 5 * 60_000) throw badRequest('The payment time cannot be in the future.');
    const result = await withTenant(req, async (tx) => {
      const r = await recordPayment(tx, schoolId, { invoiceId: req.params.id, ...req.body, receivedBy: authOf(req).userId });
      await log(req, tx, 'payment.recorded', 'payment', r.paymentId, { amountPaise: req.body.amountPaise, method: req.body.method });
      return { ...r, invoice: await getInvoice(tx, req.params.id) };
    });
    return reply.status(201).send(result);
  });

  app.post('/fees/run-overdue', { preHandler: write, schema: { tags, summary: 'Apply overdue status and late fees now (also runs daily)' } },
    async (req) => withTenant(req, async (tx) => {
      const r = await applyOverdue(tx, schoolOf(req));
      await log(req, tx, 'invoices.overdue_applied', 'invoice', null, r);
      return r;
    }));

  // ── Payments ──────────────────────────────────────────────────────────
  const paymentFilters = z.object({ from: isoDate.optional(), to: isoDate.optional(), method: z.string().optional(), q: z.string().max(80).optional() });
  const schoolZone = async (tx: any, req: any) => (await getSettings(tx, schoolOf(req), ['school.timezone']))['school.timezone'] as string;
  const paymentWhere = (q: z.infer<typeof paymentFilters>, tz: string) => and(
    q.from ? gte(payments.paidAt, sql`(${q.from}::date::timestamp at time zone ${tz})`) : undefined,
    q.to ? lt(payments.paidAt, sql`((${q.to}::date + 1)::timestamp at time zone ${tz})`) : undefined,
    q.method ? eq(payments.method, q.method) : undefined,
    q.q ? or(ilike(payments.receiptNo, `%${q.q}%`), sql`${students.firstName} || ' ' || ${students.lastName} ilike ${`%${q.q}%`}`, ilike(students.admissionNo, `%${q.q}%`)) : undefined,
  );
  const paymentRows = (tx: Tx) => orm(tx).select({
    id: payments.id, receiptNo: payments.receiptNo, amountPaise: payments.amountPaise, method: payments.method, gateway: payments.gateway,
    reference: payments.reference, paidAt: payments.paidAt, invoiceId: payments.invoiceId, invoiceNumber: sql<string>`${invoices.number}`,
    periodLabel: invoices.periodLabel, studentId: students.id, firstName: students.firstName, lastName: students.lastName,
    admissionNo: students.admissionNo, className: classes.name, sectionName: sections.name, receivedByName: users.name,
  }).from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .innerJoin(students, eq(students.id, payments.studentId))
    .innerJoin(classes, eq(classes.id, students.classId))
    .innerJoin(sections, eq(sections.id, students.sectionId))
    .leftJoin(users, eq(users.id, payments.receivedBy))
    .$dynamic();

  app.get('/fees/payments', { preHandler: read, schema: { tags, summary: 'Payments (paged)', querystring: pageQuery.merge(paymentFilters) } },
    async (req) => withTenant(req, async (tx) => {
      const q = req.query;
      const tz = await schoolZone(tx, req);
      const [agg] = await orm(tx).select({ total: sql<number>`count(*)::int`, amountPaise: sql<number>`coalesce(sum(${payments.amountPaise}), 0)`.mapWith(Number) })
        .from(payments).innerJoin(students, eq(students.id, payments.studentId)).where(paymentWhere(q, tz));
      const items = await paymentRows(tx).where(paymentWhere(q, tz)).orderBy(desc(payments.paidAt)).limit(q.pageSize).offset(offsetOf(q));
      return { items, total: agg!.total, page: q.page, pageSize: q.pageSize, totals: { amountPaise: agg!.amountPaise } };
    }));

  app.get('/fees/payments/export.csv', { preHandler: requirePerm('reports.read'), schema: { tags, summary: 'Export payments as CSV', querystring: paymentFilters } },
    async (req, reply) => {
      const rows = await withTenant(req, async (tx) => {
        const tz = await schoolZone(tx, req);
        return paymentRows(tx).where(paymentWhere(req.query, tz)).orderBy(asc(payments.paidAt));
      });
      const csv = toCsv(rows.map((r) => ({ ...r, amount: r.amountPaise / 100, student: `${r.firstName} ${r.lastName}`.trim(), paidAt: new Date(r.paidAt).toISOString() })), [
        { key: 'receiptNo', label: 'receipt_no' }, { key: 'paidAt', label: 'paid_at' }, { key: 'student', label: 'student' },
        { key: 'admissionNo', label: 'admission_no' }, { key: 'className', label: 'class' }, { key: 'sectionName', label: 'section' },
        { key: 'invoiceNumber', label: 'invoice' }, { key: 'periodLabel', label: 'period' }, { key: 'method', label: 'method' },
        { key: 'reference', label: 'reference' }, { key: 'amount', label: 'amount_inr' }, { key: 'receivedByName', label: 'received_by' },
      ]);
      return reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="payments.csv"').send(csv);
    });

  app.get('/fees/invoices/:id/invoice.pdf', { schema: { tags, summary: 'Invoice PDF (parents: own children only)', params: id } },
    async (req, reply) => {
      const { data } = await withTenant(req, async (tx) => {
        await assertInvoiceAccess(tx, authOf(req), req.params.id);
        return { data: await loadInvoicePdf(tx, req.params.id) };
      });
      await withLogo(req.server.deps.db, req.server.deps.config, data.school);
      const pdf = await renderInvoicePdf(data);
      return reply.header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `inline; filename="${data.inv.number}.pdf"`).send(pdf);
    });

  app.get('/fees/payments/:id/receipt.pdf', { schema: { tags, summary: 'Receipt PDF (parents: own children only)', params: id } },
    async (req, reply) => {
      const { receipt } = await withTenant(req, async (tx) => {
        const r = await loadReceipt(tx, req.params.id);
        await assertInvoiceAccess(tx, authOf(req), r.invoiceId);
        return { receipt: r };
      });
      await withLogo(req.server.deps.db, req.server.deps.config, receipt.school);
      const pdf = await renderReceiptPdf(receipt);
      return reply.header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `inline; filename="${receipt.receiptNo}.pdf"`).send(pdf);
    });
};

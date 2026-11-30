import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { assertOwned } from '../../core/ownership.js';
import { classes as classesTable, feeHeads as feeHeadsTable } from '../../db/schema.js';
import { audit, isoDate, offsetOf, pageQuery, toCsv } from '../../core/util.js';
import { applyOverdue, assertInvoiceAccess, generateInvoices, getInvoice, recordPayment } from './fees.service.js';
import { loadReceipt, renderReceiptPdf } from './receipt.js';
import { withLogo } from '../schools/branding.js';
import { loadInvoicePdf, renderInvoicePdf } from './invoicepdf.js';
import { getSettings } from '../settings/settings.service.js';
import { needsApproval, requestApproval, rupeeText, setDiscount } from '../accounts/controls.js';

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
    async (req) => withTenant(req, (tx) => tx`select * from fee_heads order by is_active desc, name`));

  app.post('/fees/heads', { preHandler: write, schema: { tags, summary: 'Add a fee head', body: headBody } }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const [h] = await tx`insert into fee_heads (school_id, name, code, frequency, is_active)
        values (${schoolId}, ${req.body.name}, ${req.body.code}, ${req.body.frequency}, ${req.body.isActive}) returning *`;
      await log(req, tx, 'fee_head.created', 'fee_head', h.id);
      return h;
    });
    return reply.status(201).send(row);
  });

  app.put('/fees/heads/:id', { preHandler: write, schema: { tags, summary: 'Edit a fee head', params: id, body: headBody } },
    async (req) => withTenant(req, async (tx) => {
      const [h] = await tx`update fee_heads set name = ${req.body.name}, code = ${req.body.code}, frequency = ${req.body.frequency},
        is_active = ${req.body.isActive} where id = ${req.params.id} returning *`;
      if (!h) throw notFound('Fee head');
      await log(req, tx, 'fee_head.updated', 'fee_head', h.id);
      return h;
    }));

  // ── Fee structure (class × head matrix for the current year) ─────────────
  app.get('/fees/structure', { preHandler: read, schema: { tags, summary: 'Fee structure matrix for the current academic year' } },
    async (req) => withTenant(req, async (tx) => {
      const [year] = await tx`select id, name from academic_years where is_current`;
      if (!year) throw badRequest('Set a current academic year first.');
      const classes = await tx`select id, name, grade from classes order by grade, name`;
      const heads = await tx`select id, name, code, frequency from fee_heads where is_active order by name`;
      const amounts = await tx`select class_id, fee_head_id, amount_paise from fee_structures where academic_year_id = ${year.id}`;
      return { year, classes, heads, amounts };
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
      const [year] = await tx`select id from academic_years where is_current`;
      if (!year) throw badRequest('Set a current academic year first.');
      await assertOwned(tx, classesTable, req.body.items.map((i) => i.classId), 'Class');
      await assertOwned(tx, feeHeadsTable, req.body.items.map((i) => i.feeHeadId), 'Fee head');
      for (const it of req.body.items) {
        if (it.amountPaise === 0) {
          await tx`delete from fee_structures where academic_year_id = ${year.id} and class_id = ${it.classId} and fee_head_id = ${it.feeHeadId}`;
        } else {
          await tx`insert into fee_structures (school_id, academic_year_id, class_id, fee_head_id, amount_paise)
            values (${schoolId}, ${year.id}, ${it.classId}, ${it.feeHeadId}, ${it.amountPaise})
            on conflict (academic_year_id, class_id, fee_head_id) do update set amount_paise = excluded.amount_paise`;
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
    const where = tx`true
      ${q.status === 'open' ? tx`and i.status in ('due','partial','overdue')` : q.status ? tx`and i.status = ${q.status}` : tx``}
      ${q.classId ? tx`and st.class_id = ${q.classId}` : tx``}
      ${q.sectionId ? tx`and st.section_id = ${q.sectionId}` : tx``}
      ${q.period ? tx`and i.period_label = ${q.period}` : tx``}
      ${like ? tx`and (i.number ilike ${like} or st.first_name || ' ' || st.last_name ilike ${like} or st.admission_no ilike ${like})` : tx``}`;
    const [agg] = await tx<any[]>`
      select count(*)::int as total,
        coalesce(sum(i.subtotal_paise + i.late_fee_paise - i.discount_paise) ${q.status === 'cancelled' ? tx`` : tx`filter (where i.status <> 'cancelled')`}, 0) as billed_paise,
        coalesce(sum(i.paid_paise), 0) as paid_paise
      from invoices i join students st on st.id = i.student_id where ${where}`;
    const items = await tx`
      select i.id, i.number, i.period_label, i.issue_date, i.due_date, i.status, i.paid_paise,
             i.subtotal_paise + i.late_fee_paise - i.discount_paise as total_paise,
             st.id as student_id, st.first_name, st.last_name, st.admission_no, c.name as class_name, se.name as section_name
      from invoices i join students st on st.id = i.student_id join classes c on c.id = st.class_id join sections se on se.id = st.section_id
      where ${where} order by i.due_date desc, c.grade, se.name, st.roll_no limit ${q.pageSize} offset ${offsetOf(q)}`;
    return { items, total: agg.total, page: q.page, pageSize: q.pageSize, totals: { billedPaise: agg.billedPaise, paidPaise: agg.paidPaise } };
  }));

  app.get('/fees/periods', { preHandler: read, schema: { tags, summary: 'Distinct billing periods (for filters)' } },
    async (req) => withTenant(req, async (tx) => (await tx`select period_label, min(issue_date) as d from invoices group by period_label order by d desc`).map((r: any) => r.periodLabel)));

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
      const [inv] = await tx<any[]>`select i.*, trim(st.first_name || ' ' || st.last_name) as student from invoices i join students st on st.id = i.student_id where i.id = ${req.params.id}`;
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
    const [inv] = await tx<any[]>`select * from invoices where id = ${req.params.id} for update`;
    if (!inv) throw notFound('Invoice');
    if (inv.paidPaise > 0) throw conflict('Invoices with payments cannot be cancelled. Apply a discount instead.');
    await tx`update invoices set status = 'cancelled' where id = ${inv.id}`;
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
  const paymentWhere = (tx: any, q: z.infer<typeof paymentFilters>, tz: string) => tx`true
    ${q.from ? tx`and p.paid_at >= (${q.from}::date::timestamp at time zone ${tz})` : tx``}
    ${q.to ? tx`and p.paid_at < ((${q.to}::date + 1)::timestamp at time zone ${tz})` : tx``}
    ${q.method ? tx`and p.method = ${q.method}` : tx``}
    ${q.q ? tx`and (p.receipt_no ilike ${'%' + q.q + '%'} or st.first_name || ' ' || st.last_name ilike ${'%' + q.q + '%'} or st.admission_no ilike ${'%' + q.q + '%'})` : tx``}`;
  const paymentCols = (tx: any) => tx`
    p.id, p.receipt_no, p.amount_paise, p.method, p.gateway, p.reference, p.paid_at, p.invoice_id, i.number as invoice_number,
    i.period_label, st.id as student_id, st.first_name, st.last_name, st.admission_no, c.name as class_name, se.name as section_name,
    u.name as received_by_name`;
  const paymentFrom = (tx: any) => tx`payments p join invoices i on i.id = p.invoice_id join students st on st.id = p.student_id
    join classes c on c.id = st.class_id join sections se on se.id = st.section_id left join users u on u.id = p.received_by`;

  app.get('/fees/payments', { preHandler: read, schema: { tags, summary: 'Payments (paged)', querystring: pageQuery.merge(paymentFilters) } },
    async (req) => withTenant(req, async (tx) => {
      const q = req.query;
      const tz = await schoolZone(tx, req);
      const [agg] = await tx<any[]>`select count(*)::int as total, coalesce(sum(p.amount_paise), 0) as amount_paise from ${paymentFrom(tx)} where ${paymentWhere(tx, q, tz)}`;
      const items = await tx`select ${paymentCols(tx)} from ${paymentFrom(tx)} where ${paymentWhere(tx, q, tz)} order by p.paid_at desc limit ${q.pageSize} offset ${offsetOf(q)}`;
      return { items, total: agg.total, page: q.page, pageSize: q.pageSize, totals: { amountPaise: agg.amountPaise } };
    }));

  app.get('/fees/payments/export.csv', { preHandler: requirePerm('reports.read'), schema: { tags, summary: 'Export payments as CSV', querystring: paymentFilters } },
    async (req, reply) => {
      const rows = await withTenant(req, async (tx) => {
        const tz = await schoolZone(tx, req);
        return tx<any[]>`select ${paymentCols(tx)} from ${paymentFrom(tx)} where ${paymentWhere(tx, req.query, tz)} order by p.paid_at`;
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

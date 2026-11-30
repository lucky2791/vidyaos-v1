import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { authOf, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { onlinePaymentReady } from '../fees/schoolgateway.js';
import { studentMonth } from '../attendance/attendance.routes.js';
import { visibleTo } from '../comms/audience.js';
import { sectionTimetable } from '../timetable/timetable.routes.js';
import { listHomework } from '../homework/homework.routes.js';
import { leaveBody, requestLeave, studentLeaves } from '../leave/leave.routes.js';
import { studentResults } from '../exams/exams.routes.js';
import { messageBody, postMessage, readThread } from '../messages/messages.routes.js';
import { createPass, passBody, studentPasses } from '../pickup/pickup.routes.js';
import { loadReportCards, printReportCards } from '../exams/reportcard.js';
import { studentBus } from '../transport/transport.routes.js';
import { and, desc, eq, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { circularReads, circulars as circularTable } from '../../db/schema.js';

/** Parent app endpoints. Every child id is checked against the caller's guardian links. */
async function assertChild(tx: Tx, req: FastifyRequest, studentId: string) {
  const [ok] = await tx`select 1 from guardians where user_id = ${authOf(req).userId} and student_id = ${studentId}`;
  if (!ok) throw notFound('Student');
}

export const parentRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (!authOf(req).isParent) throw forbidden('This section is for parents.'); });
  const tags = ['Parent app'];
  const child = z.object({ id: z.string().uuid() });

  app.get('/parent/home', { schema: { tags, summary: 'Home: each child\'s today status, attendance %, dues; latest circulars' } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const s = await getSettings(tx, schoolOf(req), ['school.timezone', 'payments.online_enabled', 'payments.gateway', 'attendance.low_threshold_percent']);
      const today = todayIn(s['school.timezone']);
      const children = await tx`
        select st.id, st.first_name, st.last_name, st.admission_no, st.gender, st.roll_no, c.name as class_name, se.name as section_name,
          u.name as class_teacher_name,
          (select status from attendance where student_id = st.id and date = ${today}) as today_status,
          (select round(100.0 * count(*) filter (where status in ('P','L','H')) / nullif(count(*), 0), 1) from attendance at
             join academic_years y on y.is_current and at.date between y.starts_on and y.ends_on where at.student_id = st.id) as year_percent,
          coalesce((select sum(subtotal_paise + late_fee_paise - discount_paise - paid_paise) from invoices where student_id = st.id and status in ('due','partial','overdue')), 0) as due_paise,
          (select json_build_object('id', id, 'number', number, 'dueDate', due_date, 'status', status, 'periodLabel', period_label,
                   'balancePaise', subtotal_paise + late_fee_paise - discount_paise - paid_paise)
             from invoices where student_id = st.id and status in ('due','partial','overdue') order by due_date limit 1) as next_invoice
        from guardians g join students st on st.id = g.student_id join classes c on c.id = st.class_id join sections se on se.id = st.section_id
        left join users u on u.id = se.class_teacher_id
        where g.user_id = ${a.userId} and st.status = 'active' order by st.first_name`;
      const latest = await orm(tx).select({
        id: circularTable.id, title: circularTable.title, preview: sql<string>`left(${circularTable.body}, 140)`, priority: circularTable.priority,
        publishedAt: circularTable.publishedAt, readAt: circularReads.readAt,
      }).from(circularTable)
        .leftJoin(circularReads, and(eq(circularReads.circularId, circularTable.id), eq(circularReads.userId, a.userId)))
        .where(visibleTo(tx, a)).orderBy(desc(circularTable.publishedAt)).limit(3);
      const [{ unread }] = await tx<{ unread: number }[]>`select count(*)::int as unread from notifications where user_id = ${a.userId} and read_at is null`;
      const [holiday] = await tx`select name from holidays where date = ${today}`;
      return { today, holiday: holiday?.name ?? null, onlinePayments: s['payments.online_enabled'] && await onlinePaymentReady(tx, req.server.deps.config, schoolOf(req), s['payments.gateway']), lowThreshold: s['attendance.low_threshold_percent'], children, circulars: latest, unreadNotifications: unread };
    }));

  app.get('/parent/children/:id/attendance', {
    schema: { tags, summary: 'Month calendar for my child', params: child, querystring: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    await assertChild(tx, req, req.params.id);
    const s = await getSettings(tx, schoolOf(req), ['school.timezone']);
    return studentMonth(tx, schoolOf(req), req.params.id, req.query.month ?? todayIn(s['school.timezone']).slice(0, 7));
  }));

  app.get('/parent/children/:id/invoices', { schema: { tags, summary: 'Invoices of my child', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return tx`
        select id, number, period_label, issue_date, due_date, status, paid_paise, late_fee_paise, discount_paise,
               subtotal_paise + late_fee_paise - discount_paise as total_paise,
               greatest(0, subtotal_paise + late_fee_paise - discount_paise - paid_paise) as balance_paise
        from invoices where student_id = ${req.params.id} and status <> 'cancelled' order by due_date desc`;
    }));

  app.get('/parent/children/:id/timetable', { schema: { tags, summary: 'Weekly timetable of my child', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const [st] = await tx<{ sectionId: string }[]>`select section_id from students where id = ${req.params.id}`;
      return sectionTimetable(tx, st.sectionId);
    }));

  app.get('/parent/children/:id/bus', { schema: { tags, summary: 'Bus route of my child and the running trip', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return studentBus(tx, req.params.id);
    }));

  app.get('/parent/children/:id/homework', { schema: { tags, summary: 'Recent homework of my child', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const [st] = await tx<{ sectionId: string }[]>`select section_id from students where id = ${req.params.id}`;
      return listHomework(tx, { sectionIds: [st.sectionId], limit: 60, offset: 0 });
    }));

  app.get('/parent/children/:id/leaves', { schema: { tags, summary: 'Leave requests of my child', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return studentLeaves(tx, req.params.id);
    }));

  app.post('/parent/children/:id/leaves', { schema: { tags, summary: 'Ask for leave for my child', params: child, body: leaveBody } },
    async (req, reply) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        await assertChild(tx, req, req.params.id);
        const made = await requestLeave(tx, a, schoolId, req.params.id, req.body);
        await audit(tx, req, { schoolId, userId: a.userId, action: 'leave.requested', entity: 'leave_request', entityId: made.id });
        return made;
      });
      return reply.status(201).send(row);
    });

  app.post('/parent/leaves/:id/cancel', { schema: { tags, summary: 'Cancel my pending leave request', params: child } },
    async (req) => withTenant(req, async (tx) => {
      const [l] = await tx<{ studentId: string }[]>`select student_id from leave_requests where id = ${req.params.id}`;
      if (!l) throw notFound('Leave request');
      await assertChild(tx, req, l.studentId);
      const [row] = await tx`update leave_requests set status = 'cancelled' where id = ${req.params.id} and status = 'pending' returning id`;
      if (!row) throw conflict('Only a pending request can be cancelled.');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'leave.cancelled', entity: 'leave_request', entityId: row.id });
      return { ok: true };
    }));

  app.get('/parent/children/:id/results', { schema: { tags, summary: 'Published exam results of my child', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return studentResults(tx, req.params.id);
    }));

  app.get('/parent/children/:id/results/:examId/report-card.pdf', {
    schema: { tags, summary: 'Report card of my child', params: child.extend({ examId: z.string().uuid() }) },
  }, async (req, reply) => {
    const cards = await withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return loadReportCards(tx, req.params.examId, [req.params.id]);
    });
    const pdf = await printReportCards(app.deps.db, app.deps.config, cards);
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', 'inline; filename="report-card.pdf"').send(pdf);
  });

  app.get('/parent/children/:id/messages', { schema: { tags, summary: 'Chat with the class teacher of my child', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return readThread(tx, authOf(req), schoolOf(req), req.params.id);
    }));

  app.post('/parent/children/:id/messages', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } }, schema: { tags, summary: 'Write to the class teacher', params: child, body: messageBody } },
    async (req, reply) => {
      const row = await withTenant(req, async (tx) => {
        await assertChild(tx, req, req.params.id);
        return postMessage(tx, authOf(req), schoolOf(req), req.params.id, req.body.body);
      });
      return reply.status(201).send(row);
    });

  app.get('/parent/children/:id/pickup-passes', { schema: { tags, summary: 'Pickup passes of my child from today', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return studentPasses(tx, schoolOf(req), req.params.id);
    }));

  app.post('/parent/children/:id/pickup-passes', { schema: { tags, summary: 'Make a pickup pass', params: child, body: passBody } },
    async (req, reply) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        await assertChild(tx, req, req.params.id);
        const made = await createPass(tx, a, schoolId, req.params.id, req.body);
        await audit(tx, req, { schoolId, userId: a.userId, action: 'pickup.pass_created', entity: 'pickup_pass', entityId: made.id });
        return made;
      });
      return reply.status(201).send(row);
    });

  app.post('/parent/pickup-passes/:id/cancel', { schema: { tags, summary: 'Cancel an unused pickup pass', params: child } },
    async (req) => withTenant(req, async (tx) => {
      const [p] = await tx<{ studentId: string }[]>`select student_id from pickup_passes where id = ${req.params.id}`;
      if (!p) throw notFound('Pickup pass');
      await assertChild(tx, req, p.studentId);
      const [row] = await tx`update pickup_passes set cancelled_at = now() where id = ${req.params.id} and used_at is null and cancelled_at is null returning id`;
      if (!row) throw conflict('This pass was already used or cancelled.');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'pickup.pass_cancelled', entity: 'pickup_pass', entityId: row.id });
      return { ok: true };
    }));

  app.get('/parent/payments', { schema: { tags, summary: 'Payment history for all my children' } },
    async (req) => withTenant(req, (tx) => tx`
      select p.id, p.receipt_no, p.amount_paise, p.method, p.paid_at, i.number as invoice_number, i.period_label,
             st.id as student_id, st.first_name, st.last_name
      from payments p join invoices i on i.id = p.invoice_id join students st on st.id = p.student_id
      join guardians g on g.student_id = st.id and g.user_id = ${authOf(req).userId}
      order by p.paid_at desc limit 100`));
};

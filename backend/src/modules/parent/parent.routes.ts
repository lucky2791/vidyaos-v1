import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { authOf, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, isoMonth, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { onlinePaymentReady } from '../fees/schoolgateway.js';
import { studentMonth } from '../attendance/attendance.routes.js';
import { visibleTo } from '../comms/audience.js';
import { sectionTimetable } from '../timetable/timetable.routes.js';
import { listHomework } from '../homework/homework.routes.js';
import { fileBytes, sendFile } from '../homework/homework.files.js';
import { leaveBody, requestLeave, studentLeaves } from '../leave/leave.routes.js';
import { studentResults } from '../exams/exams.routes.js';
import { messageBody, postMessage, readThread } from '../messages/messages.routes.js';
import { createPass, passBody, studentPasses } from '../pickup/pickup.routes.js';
import { loadReportCards, printReportCards } from '../exams/reportcard.js';
import { askDoubt, childDoubts } from '../academic/academic.routes.js';
import { recordFeedback } from '../leader/leader.routes.js';
import { renewLoan, studentLibrary } from '../library/library.routes.js';
import { studentBus } from '../transport/transport.routes.js';
import { and, asc, between, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import {
  academicYears, attendance, circularReads, circulars as circularTable, classes, guardians, holidays, homework, homeworkFiles, invoices, leaveRequests,
  libraryLoans, notifications, payments, pickupPasses, sections, students, users,
} from '../../db/schema.js';

/** Parent app endpoints. Every child id is checked against the caller's guardian links. */
async function assertChild(tx: Tx, req: FastifyRequest, studentId: string) {
  const [ok] = await orm(tx).select({ id: guardians.id }).from(guardians).where(and(eq(guardians.userId, authOf(req).userId), eq(guardians.studentId, studentId)));
  if (!ok) throw notFound('Student');
}

const sectionOf = async (tx: Tx, studentId: string) =>
  (await orm(tx).select({ id: students.sectionId }).from(students).where(eq(students.id, studentId)))[0]!.id;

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
      const q = orm(tx);
      const openBills = and(eq(invoices.studentId, students.id), inArray(invoices.status, ['due', 'partial', 'overdue']));
      const balance = sql`${invoices.subtotalPaise} + ${invoices.lateFeePaise} - ${invoices.discountPaise} - ${invoices.paidPaise}`;
      const todayStatus = q.select({ status: attendance.status }).from(attendance).where(and(eq(attendance.studentId, students.id), eq(attendance.date, today)));
      const yearPercent = q.select({ percent: sql`round(100.0 * count(*) filter (where ${attendance.status} in ('P','L','H')) / nullif(count(*), 0), 1)` })
        .from(attendance)
        .innerJoin(academicYears, and(eq(academicYears.isCurrent, true), between(attendance.date, academicYears.startsOn, academicYears.endsOn)))
        .where(eq(attendance.studentId, students.id));
      const due = q.select({ total: sql`sum(${balance})` }).from(invoices).where(openBills);
      const nextBill = q.select({ bill: sql`json_build_object('id', ${invoices.id}, 'number', ${invoices.number}, 'dueDate', ${invoices.dueDate},
          'status', ${invoices.status}, 'periodLabel', ${invoices.periodLabel}, 'balancePaise', ${balance})` })
        .from(invoices).where(openBills).orderBy(asc(invoices.dueDate)).limit(1);
      const children = await q.select({
        id: students.id, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, gender: students.gender,
        rollNo: students.rollNo, className: classes.name, sectionName: sections.name, classTeacherName: users.name,
        todayStatus: sql<string | null>`${todayStatus}`, yearPercent: sql<number | null>`${yearPercent}`,
        duePaise: sql<number>`coalesce(${due}, 0)`.mapWith(Number), nextInvoice: sql<any>`${nextBill}`,
      }).from(guardians)
        .innerJoin(students, eq(students.id, guardians.studentId))
        .innerJoin(classes, eq(classes.id, students.classId))
        .innerJoin(sections, eq(sections.id, students.sectionId))
        .leftJoin(users, eq(users.id, sections.classTeacherId))
        .where(and(eq(guardians.userId, a.userId), eq(students.status, 'active')))
        .orderBy(asc(students.firstName));
      const latest = await orm(tx).select({
        id: circularTable.id, title: circularTable.title, preview: sql<string>`left(${circularTable.body}, 140)`, priority: circularTable.priority,
        publishedAt: circularTable.publishedAt, readAt: circularReads.readAt,
      }).from(circularTable)
        .leftJoin(circularReads, and(eq(circularReads.circularId, circularTable.id), eq(circularReads.userId, a.userId)))
        .where(visibleTo(tx, a)).orderBy(desc(circularTable.publishedAt)).limit(3);
      const unread = await q.$count(notifications, and(eq(notifications.userId, a.userId), isNull(notifications.readAt)));
      const [holiday] = await q.select({ name: holidays.name }).from(holidays).where(eq(holidays.date, today));
      return { today, holiday: holiday?.name ?? null, onlinePayments: s['payments.online_enabled'] && await onlinePaymentReady(tx, req.server.deps.config, schoolOf(req), s['payments.gateway']), lowThreshold: s['attendance.low_threshold_percent'], children, circulars: latest, unreadNotifications: unread };
    }));

  app.get('/parent/children/:id/attendance', {
    schema: { tags, summary: 'Month calendar for my child', params: child, querystring: z.object({ month: isoMonth.optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    await assertChild(tx, req, req.params.id);
    const s = await getSettings(tx, schoolOf(req), ['school.timezone']);
    return studentMonth(tx, schoolOf(req), req.params.id, req.query.month ?? todayIn(s['school.timezone']).slice(0, 7));
  }));

  app.get('/parent/children/:id/invoices', { schema: { tags, summary: 'Invoices of my child', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const total = sql`${invoices.subtotalPaise} + ${invoices.lateFeePaise} - ${invoices.discountPaise}`;
      return orm(tx).select({
        id: invoices.id, number: invoices.number, periodLabel: invoices.periodLabel, issueDate: invoices.issueDate, dueDate: invoices.dueDate,
        status: invoices.status, paidPaise: invoices.paidPaise, lateFeePaise: invoices.lateFeePaise, discountPaise: invoices.discountPaise,
        totalPaise: sql<number>`${total}`.mapWith(Number), balancePaise: sql<number>`greatest(0, ${total} - ${invoices.paidPaise})`.mapWith(Number),
      }).from(invoices).where(and(eq(invoices.studentId, req.params.id), ne(invoices.status, 'cancelled'))).orderBy(desc(invoices.dueDate));
    }));

  app.get('/parent/children/:id/timetable', { schema: { tags, summary: 'Weekly timetable of my child', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return sectionTimetable(tx, await sectionOf(tx, req.params.id));
    }));

  app.get('/parent/children/:id/bus', { schema: { tags, summary: 'Bus route of my child and the running trip', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return studentBus(tx, req.params.id);
    }));

  app.get('/parent/children/:id/homework', { schema: { tags, summary: 'Recent homework of my child', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return listHomework(tx, { sectionIds: [await sectionOf(tx, req.params.id)], limit: 60, offset: 0 });
    }));

  app.get('/parent/children/:id/homework/files/:fileId', { schema: { tags, summary: 'A file attached to my child\'s homework', params: child.extend({ fileId: z.string().uuid() }) } }, async (req, reply) => {
    const row = await withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const section = await sectionOf(tx, req.params.id);
      // The file must belong to homework given to this child's own section.
      const [f] = await orm(tx).select({ name: homeworkFiles.name, mime: homeworkFiles.mime, storage: homeworkFiles.storage, objectKey: homeworkFiles.objectKey, data: homeworkFiles.data })
        .from(homeworkFiles).innerJoin(homework, eq(homework.id, homeworkFiles.homeworkId))
        .where(and(eq(homeworkFiles.id, req.params.fileId), eq(homework.sectionId, section)));
      return f;
    });
    if (!row) throw notFound('File');
    return sendFile(reply, row, await fileBytes(app.deps.db, app.deps.config, row));
  });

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
      const q = orm(tx);
      const [l] = await q.select({ studentId: leaveRequests.studentId }).from(leaveRequests).where(eq(leaveRequests.id, req.params.id));
      if (!l) throw notFound('Leave request');
      await assertChild(tx, req, l.studentId);
      const [row] = await q.update(leaveRequests).set({ status: 'cancelled' })
        .where(and(eq(leaveRequests.id, req.params.id), eq(leaveRequests.status, 'pending'))).returning({ id: leaveRequests.id });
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
      const q = orm(tx);
      const [p] = await q.select({ studentId: pickupPasses.studentId }).from(pickupPasses).where(eq(pickupPasses.id, req.params.id));
      if (!p) throw notFound('Pickup pass');
      await assertChild(tx, req, p.studentId);
      const [row] = await q.update(pickupPasses).set({ cancelledAt: sql`now()` })
        .where(and(eq(pickupPasses.id, req.params.id), isNull(pickupPasses.usedAt), isNull(pickupPasses.cancelledAt))).returning({ id: pickupPasses.id });
      if (!row) throw conflict('This pass was already used or cancelled.');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'pickup.pass_cancelled', entity: 'pickup_pass', entityId: row.id });
      return { ok: true };
    }));

  app.get('/parent/children/:id/doubts', { schema: { tags, summary: 'Questions my child has asked and the answers', params: child } },
    async (req) => withTenant(req, async (tx) => { await assertChild(tx, req, req.params.id); return childDoubts(tx, req.params.id); }));

  app.post('/parent/children/:id/doubts', { schema: { tags, summary: 'Ask the teacher a question', params: child, body: z.object({
    subject: z.string().trim().min(2).max(60), question: z.string().trim().min(5).max(1000) }) } },
  async (req, reply) => {
    const d = await withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return askDoubt(tx, schoolOf(req), authOf(req).userId, req.params.id, req.body.subject, req.body.question);
    });
    return reply.status(201).send({ id: d.id, status: d.status });
  });

  app.post('/parent/feedback', { schema: { tags, summary: 'Tell the school how things are going; read as a rating by area', body: z.object({
    category: z.enum(['teaching', 'fees', 'transport', 'canteen', 'safety', 'communication', 'other']), rating: z.number().int().min(1).max(5),
    body: z.string().trim().max(500).default(''), studentId: z.string().uuid().optional() }) } },
  async (req, reply) => {
    const row = await withTenant(req, async (tx) => {
      if (req.body.studentId) await assertChild(tx, req, req.body.studentId);
      return recordFeedback(tx, schoolOf(req), { source: 'parent', ...req.body, createdBy: authOf(req).userId });
    });
    return reply.status(201).send({ id: row.id, sentiment: row.sentiment });
  });

  app.get('/parent/children/:id/library', { schema: { tags, summary: 'Books my child has borrowed, fines and reading count', params: child } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      return studentLibrary(tx, schoolOf(req), req.params.id);
    }));

  app.post('/parent/children/:id/library/:loanId/renew', { schema: { tags, summary: 'Renew a borrowed book', params: child.extend({ loanId: z.string().uuid() }) } },
    async (req) => withTenant(req, async (tx) => {
      await assertChild(tx, req, req.params.id);
      const [own] = await orm(tx).select({ id: libraryLoans.id }).from(libraryLoans)
        .where(and(eq(libraryLoans.id, req.params.loanId), eq(libraryLoans.studentId, req.params.id)));
      if (!own) throw notFound('Loan');
      const row = await renewLoan(tx, schoolOf(req), own.id);
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'library.renewed', entity: 'library_loan', entityId: own.id });
      return row;
    }));

  app.get('/parent/payments', { schema: { tags, summary: 'Payment history for all my children' } },
    async (req) => withTenant(req, (tx) => orm(tx).select({
      id: payments.id, receiptNo: payments.receiptNo, amountPaise: payments.amountPaise, method: payments.method, paidAt: payments.paidAt,
      invoiceNumber: sql<string>`${invoices.number}`, periodLabel: invoices.periodLabel, studentId: students.id,
      firstName: students.firstName, lastName: students.lastName,
    }).from(payments)
      .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
      .innerJoin(students, eq(students.id, payments.studentId))
      .innerJoin(guardians, and(eq(guardians.studentId, students.id), eq(guardians.userId, authOf(req).userId)))
      .orderBy(desc(payments.paidAt)).limit(100)));
};

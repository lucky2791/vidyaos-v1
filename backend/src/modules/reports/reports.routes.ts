import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { addDays, boolQuery, isoDate, todayIn, toCsv } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { attendancePercent } from '../attendance/attendance.domain.js';
import { visibleSections } from '../students/students.access.js';
import { and, asc, between, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { orm, report } from '../../core/orm.js';
import { attendance, classes, guardians, invoices, payments, sections, students, users } from '../../db/schema.js';

const format = z.enum(['json', 'csv']).default('json');

function sendCsv(reply: FastifyReply, name: string, rows: Record<string, unknown>[], columns: { key: string; label: string }[]) {
  return reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${name}.csv"`).send(toCsv(rows, columns));
}

export const reportsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requirePerm('reports.read', 'attendance.read'));
  const tags = ['Reports'];

  app.get('/reports/attendance', {
    schema: {
      tags, summary: 'Attendance by student for a period (flags students below the threshold)',
      querystring: z.object({ from: isoDate.optional(), to: isoDate.optional(), classId: z.string().uuid().optional(), sectionId: z.string().uuid().optional(), format }),
    },
  }, async (req, reply) => {
    const data = await withTenant(req, async (tx) => {
      const s = await getSettings(tx, schoolOf(req), ['school.timezone', 'attendance.low_threshold_percent', 'attendance.count_late_as_present']);
      const to = req.query.to ?? todayIn(s['school.timezone']);
      const from = req.query.from ?? addDays(to, -29);
      const marks = (status: string) => sql<number>`count(${attendance.id}) filter (where ${attendance.status} = ${status})::int`;
      const chosen = and(
        eq(students.status, 'active'), visibleSections(tx, authOf(req)),
        req.query.classId ? eq(students.classId, req.query.classId) : undefined,
        req.query.sectionId ? eq(students.sectionId, req.query.sectionId) : undefined,
      );
      const rows = await orm(tx).select({
        id: students.id, admissionNo: students.admissionNo, firstName: students.firstName, lastName: students.lastName, rollNo: students.rollNo,
        className: classes.name, sectionName: sections.name, days: sql<number>`count(${attendance.id})::int`,
        present: marks('P'), absent: marks('A'), late: marks('L'), halfDay: marks('H'),
      }).from(students)
        .innerJoin(classes, eq(classes.id, students.classId))
        .innerJoin(sections, eq(sections.id, students.sectionId))
        .leftJoin(attendance, and(eq(attendance.studentId, students.id), between(attendance.date, from, to)))
        .where(chosen)
        .groupBy(students.id, classes.name, classes.grade, sections.name)
        .orderBy(asc(classes.grade), asc(sections.name), sql`${students.rollNo} nulls last`, asc(students.firstName));
      // How many days of the period have any mark: without it an average of one day reads like the whole period.
      const [span] = await orm(tx).select({ days: sql<number>`count(distinct ${attendance.date})::int` }).from(students)
        // A teacher's limit is put on sections, so they have to be part of this query too.
        .innerJoin(sections, eq(sections.id, students.sectionId))
        .innerJoin(attendance, and(eq(attendance.studentId, students.id), between(attendance.date, from, to)))
        .where(chosen);
      const items = rows.map((r) => {
        const percent = attendancePercent(r, s['attendance.count_late_as_present']);
        return { ...r, percent, low: percent !== null && percent < s['attendance.low_threshold_percent'] };
      });
      const marked = items.filter((i) => i.days > 0);
      const avg = marked.length ? Math.round((10 * marked.reduce((t, i) => t + (i.percent ?? 0), 0)) / marked.length) / 10 : null;
      return { from, to, threshold: s['attendance.low_threshold_percent'], summary: { students: items.length, markedStudents: marked.length, markedDays: span!.days, averagePercent: avg, low: items.filter((i) => i.low).length }, items };
    });
    if (req.query.format === 'csv') {
      return sendCsv(reply, `attendance-${data.from}-to-${data.to}`, data.items.map((i) => ({ ...i, name: `${i.firstName} ${i.lastName}`.trim() })), [
        { key: 'admissionNo', label: 'admission_no' }, { key: 'name', label: 'student' }, { key: 'className', label: 'class' },
        { key: 'sectionName', label: 'section' }, { key: 'rollNo', label: 'roll_no' }, { key: 'days', label: 'days_marked' },
        { key: 'present', label: 'present' }, { key: 'absent', label: 'absent' }, { key: 'late', label: 'late' },
        { key: 'halfDay', label: 'half_day' }, { key: 'percent', label: 'percent' }, { key: 'low', label: 'below_threshold' },
      ]);
    }
    return data;
  });

  app.get('/reports/collection', {
    preHandler: requirePerm('reports.read'),
    schema: { tags, summary: 'Fee collection by day, method and class', querystring: z.object({ from: isoDate.optional(), to: isoDate.optional(), format }) },
  }, async (req, reply) => {
    const data = await withTenant(req, async (tx) => {
      const s = await getSettings(tx, schoolOf(req), ['school.timezone']);
      const to = req.query.to ?? todayIn(s['school.timezone']);
      const from = req.query.from ?? to.slice(0, 8) + '01';
      // Bounds on paid_at itself: a date worked out from each row hides it from the index and made this very slow.
      const zone = s['school.timezone'];
      const range = and(
        gte(payments.paidAt, sql`(${from}::date::timestamp at time zone ${zone})`),
        lt(payments.paidAt, sql`((${to}::date + 1)::timestamp at time zone ${zone})`),
      );
      const q = orm(tx);
      const money = sql<number>`coalesce(sum(${payments.amountPaise}), 0)`.mapWith(Number);
      // Every day of the period, also those without a payment, so it is written as SQL.
      const daily = await report<{ date: string; amountPaise: number; count: number }>(tx, sql`
        select d::date as date, coalesce(sum(p.amount_paise), 0) as amount_paise, count(p.id)::int as count
        from generate_series(${from}::date, ${to}::date, interval '1 day') d
        left join payments p on (p.paid_at at time zone ${zone})::date = d::date
        group by d order by d`);
      const byMethod = await q.select({ method: payments.method, count: sql<number>`count(*)::int`, amountPaise: money })
        .from(payments).where(range).groupBy(payments.method).orderBy(desc(money));
      const byClass = await q.select({ className: classes.name, count: sql<number>`count(${payments.id})::int`, amountPaise: money })
        .from(classes)
        .leftJoin(students, eq(students.classId, classes.id))
        .leftJoin(payments, and(eq(payments.studentId, students.id), range))
        .groupBy(classes.id).orderBy(asc(classes.grade));
      const [t] = await q.select({ amountPaise: money, count: sql<number>`count(*)::int` }).from(payments).where(range);
      return { from, to, total: t, daily, byMethod, byClass };
    });
    if (req.query.format === 'csv') {
      return sendCsv(reply, `collection-${data.from}-to-${data.to}`, data.daily.map((d) => ({ ...d, amount: d.amountPaise / 100 })), [
        { key: 'date', label: 'date' }, { key: 'count', label: 'payments' }, { key: 'amount', label: 'amount_inr' },
      ]);
    }
    return data;
  });

  app.get('/reports/defaulters', {
    preHandler: requirePerm('reports.read'),
    schema: { tags, summary: 'Students with overdue or unpaid fees, with guardian contact', querystring: z.object({ classId: z.string().uuid().optional(), onlyOverdue: boolQuery.default(true), format }) },
  }, async (req, reply) => {
    const data = await withTenant(req, async (tx) => {
      const s = await getSettings(tx, schoolOf(req), ['school.timezone']);
      const today = todayIn(s['school.timezone']);
      const q = orm(tx);
      const contact = (column: AnyPgColumn) => sql<string | null>`${q.select({ value: column }).from(guardians)
        .innerJoin(users, eq(users.id, guardians.userId)).where(eq(guardians.studentId, students.id)).orderBy(desc(guardians.isPrimary)).limit(1)}`;
      const owed = sql<number>`sum(${invoices.subtotalPaise} + ${invoices.lateFeePaise} - ${invoices.discountPaise} - ${invoices.paidPaise})`.mapWith(Number);
      const items = await q.select({
        id: students.id, admissionNo: students.admissionNo, firstName: students.firstName, lastName: students.lastName,
        className: classes.name, sectionName: sections.name, invoices: sql<number>`count(${invoices.id})::int`, duePaise: owed,
        oldestDue: sql<string>`min(${invoices.dueDate})`, daysOverdue: sql<number>`${today}::date - min(${invoices.dueDate})`,
        guardianName: contact(users.name), guardianPhone: contact(users.phone),
      }).from(invoices)
        .innerJoin(students, eq(students.id, invoices.studentId))
        .innerJoin(classes, eq(classes.id, students.classId))
        .innerJoin(sections, eq(sections.id, students.sectionId))
        .where(and(
          req.query.onlyOverdue ? eq(invoices.status, 'overdue') : inArray(invoices.status, ['due', 'partial', 'overdue']),
          req.query.classId ? eq(students.classId, req.query.classId) : undefined,
        ))
        .groupBy(students.id, classes.name, classes.grade, sections.name)
        .orderBy(desc(owed));
      const totalDue = items.reduce((t, i) => t + i.duePaise, 0);
      return { today, summary: { students: items.length, duePaise: totalDue }, items };
    });
    if (req.query.format === 'csv') {
      return sendCsv(reply, `defaulters-${data.today}`, data.items.map((i) => ({ ...i, name: `${i.firstName} ${i.lastName}`.trim(), due: i.duePaise / 100 })), [
        { key: 'admissionNo', label: 'admission_no' }, { key: 'name', label: 'student' }, { key: 'className', label: 'class' },
        { key: 'sectionName', label: 'section' }, { key: 'invoices', label: 'open_invoices' }, { key: 'due', label: 'due_inr' },
        { key: 'oldestDue', label: 'oldest_due_date' }, { key: 'daysOverdue', label: 'days_overdue' },
        { key: 'guardianName', label: 'guardian' }, { key: 'guardianPhone', label: 'guardian_phone' },
      ]);
    }
    return data;
  });
};

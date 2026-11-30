import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { addDays, boolQuery, isoDate, todayIn, toCsv } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { attendancePercent } from '../attendance/attendance.domain.js';
import { visibleSections } from '../students/students.access.js';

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
      const rows = await tx<any[]>`
        select st.id, st.admission_no, st.first_name, st.last_name, st.roll_no, c.name as class_name, se.name as section_name,
          count(a.id)::int as days, count(a.id) filter (where a.status = 'P')::int as present, count(a.id) filter (where a.status = 'A')::int as absent,
          count(a.id) filter (where a.status = 'L')::int as late, count(a.id) filter (where a.status = 'H')::int as half_day
        from students st join classes c on c.id = st.class_id join sections se on se.id = st.section_id
        left join attendance a on a.student_id = st.id and a.date between ${from} and ${to}
        where st.status = 'active' and ${visibleSections(tx, authOf(req))} ${req.query.classId ? tx`and st.class_id = ${req.query.classId}` : tx``}
          ${req.query.sectionId ? tx`and st.section_id = ${req.query.sectionId}` : tx``}
        group by st.id, c.name, c.grade, se.name order by c.grade, se.name, st.roll_no nulls last, st.first_name`;
      const items = rows.map((r) => {
        const percent = attendancePercent(r, s['attendance.count_late_as_present']);
        return { ...r, percent, low: percent !== null && percent < s['attendance.low_threshold_percent'] };
      });
      const marked = items.filter((i) => i.days > 0);
      const avg = marked.length ? Math.round((10 * marked.reduce((t, i) => t + (i.percent ?? 0), 0)) / marked.length) / 10 : null;
      return { from, to, threshold: s['attendance.low_threshold_percent'], summary: { students: items.length, averagePercent: avg, low: items.filter((i) => i.low).length }, items };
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
      const range = tx`p.paid_at >= (${from}::date::timestamp at time zone ${s['school.timezone']}) and p.paid_at < ((${to}::date + 1)::timestamp at time zone ${s['school.timezone']})`;
      const daily = await tx`
        select d::date as date, coalesce(sum(p.amount_paise), 0) as amount_paise, count(p.id)::int as count
        from generate_series(${from}::date, ${to}::date, interval '1 day') d
        left join payments p on (p.paid_at at time zone ${s['school.timezone']})::date = d::date
        group by d order by d`;
      const byMethod = await tx`select method, count(*)::int as count, sum(amount_paise) as amount_paise from payments p where ${range} group by method order by amount_paise desc`;
      const byClass = await tx`
        select c.name as class_name, count(p.id)::int as count, coalesce(sum(p.amount_paise), 0) as amount_paise
        from classes c left join students st on st.class_id = c.id left join payments p on p.student_id = st.id and ${range}
        group by c.id order by c.grade`;
      const [t] = await tx<any[]>`select coalesce(sum(amount_paise), 0) as amount_paise, count(*)::int as count from payments p where ${range}`;
      return { from, to, total: t, daily, byMethod, byClass };
    });
    if (req.query.format === 'csv') {
      return sendCsv(reply, `collection-${data.from}-to-${data.to}`, (data.daily as any[]).map((d) => ({ ...d, amount: d.amountPaise / 100 })), [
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
      const items = await tx<any[]>`
        select st.id, st.admission_no, st.first_name, st.last_name, c.name as class_name, se.name as section_name,
          count(i.id)::int as invoices, sum(i.subtotal_paise + i.late_fee_paise - i.discount_paise - i.paid_paise) as due_paise,
          min(i.due_date) as oldest_due, ${today}::date - min(i.due_date) as days_overdue,
          (select u.name from guardians g join users u on u.id = g.user_id where g.student_id = st.id order by g.is_primary desc limit 1) as guardian_name,
          (select u.phone from guardians g join users u on u.id = g.user_id where g.student_id = st.id order by g.is_primary desc limit 1) as guardian_phone
        from invoices i join students st on st.id = i.student_id join classes c on c.id = st.class_id join sections se on se.id = st.section_id
        where ${req.query.onlyOverdue ? tx`i.status = 'overdue'` : tx`i.status in ('due','partial','overdue')`}
          ${req.query.classId ? tx`and st.class_id = ${req.query.classId}` : tx``}
        group by st.id, c.name, c.grade, se.name order by due_paise desc`;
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

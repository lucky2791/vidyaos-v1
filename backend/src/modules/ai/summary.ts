import { sql } from 'drizzle-orm';
import { can, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { report } from '../../core/orm.js';
import { addDays } from '../../core/util.js';

const rupees = (paise: number | string | null) => Math.round(Number(paise ?? 0) / 100);

/**
 * The only school data "Ask Vidya" sends to the AI service: class-wise and school-wide totals.
 * No names, phone numbers, addresses, ids or free text typed by anyone.
 * Each part is included only if the person asking may see it in the app.
 */
export async function schoolSummary(tx: Tx, a: AuthContext, today: string) {
  const out: Record<string, unknown> = { today };
  const since = addDays(today, -30);

  if (can(a, 'students.read')) {
    out.studentsByClass = await report(tx, sql`
      select c.name as class, count(st.id)::int as students from classes c
      left join students st on st.class_id = c.id and st.status = 'active' group by c.id, c.name, c.grade order by c.grade`);
  }
  if (can(a, 'attendance.read')) {
    out.attendanceLast30DaysByClass = await report(tx, sql`
      select c.name as class, round(100.0 * count(*) filter (where at.status in ('P','L','H')) / nullif(count(*), 0), 1)::float as present_percent
      from attendance at join sections se on se.id = at.section_id join classes c on c.id = se.class_id
      where at.date between ${since} and ${today} group by c.id, c.name, c.grade order by c.grade`);
    out.attendanceByDayLast14 = await report(tx, sql`
      select date::text as date, round(100.0 * count(*) filter (where status in ('P','L','H')) / nullif(count(*), 0), 1)::float as present_percent
      from attendance where date between ${addDays(today, -14)} and ${today} group by date order by date`);
  }
  if (can(a, 'fees.read')) {
    const pending = await report<{ class: string; students: number; pendingPaise: string; overduePaise: string }>(tx, sql`
      select c.name as class, count(distinct i.student_id)::int as students,
        sum(i.subtotal_paise + i.late_fee_paise - i.discount_paise - i.paid_paise) as pending_paise,
        coalesce(sum(i.subtotal_paise + i.late_fee_paise - i.discount_paise - i.paid_paise) filter (where i.status = 'overdue'), 0) as overdue_paise
      from invoices i join students st on st.id = i.student_id join classes c on c.id = st.class_id
      where i.status in ('due','partial','overdue') group by c.id, c.name, c.grade order by c.grade`);
    out.feesPendingByClass = pending.map((r) => ({ class: r.class, studentsWithDues: r.students, pendingRupees: rupees(r.pendingPaise), overdueRupees: rupees(r.overduePaise) }));
    const months = await report<{ month: string; paise: string }>(tx, sql`
      select to_char(date_trunc('month', paid_at), 'YYYY-MM') as month, sum(amount_paise) as paise from payments
      where paid_at >= date_trunc('month', ${today}::date) - interval '5 months' group by 1 order by 1`);
    out.feesCollectedByMonth = months.map((m) => ({ month: m.month, rupees: rupees(m.paise) }));
  }
  if (can(a, 'marks.enter') || can(a, 'exams.manage')) {
    out.publishedExamAveragesByClass = await report(tx, sql`
      select e.name as exam, c.name as class, p.subject, round(avg(100.0 * m.marks / p.max_marks), 1)::float as average_percent
      from exams e join exam_papers p on p.exam_id = e.id join classes c on c.id = p.class_id
      join exam_marks m on m.paper_id = p.id and not m.absent
      join academic_years y on y.id = e.academic_year_id and y.is_current
      where e.status = 'published' group by e.name, c.name, c.grade, p.subject order by e.name, c.grade, p.subject`);
  }
  if (can(a, 'hr.manage')) {
    const [row] = await report<{ student: number; staff: number }>(tx, sql`
      select (select count(*)::int from leave_requests where status = 'pending') as student,
             (select count(*)::int from staff_leaves where status = 'pending') as staff`);
    out.leaveRequestsWaiting = { students: row.student, staff: row.staff };
  }
  return out;
}

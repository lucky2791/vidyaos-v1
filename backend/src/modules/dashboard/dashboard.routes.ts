import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf, can, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { addDays, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';

export const dashboardRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);

  app.get('/approvals', {
    preHandler: requirePerm('hr.manage'),
    schema: { tags: ['Dashboard'], summary: 'Work waiting for the owner or principal' },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const s = await getSettings(tx, schoolOf(req), ['school.timezone']);
    const today = todayIn(s['school.timezone']);
    // Student leave is listed only for people who may decide it for the whole school.
    const students = can(a, 'leave.decide') && can(a, 'attendance.mark_any');
    const leaves = await tx`
      select *, count(*) over ()::int as total from (
        select l.id, 'student' as type, trim(st.first_name || ' ' || st.last_name) || ' · ' || c.name || '-' || se.name as title,
          l.from_date, l.to_date, l.reason, l.created_at
        from leave_requests l join students st on st.id = l.student_id join sections se on se.id = st.section_id join classes c on c.id = se.class_id
        where l.status = 'pending' and ${students ? tx`true` : tx`false`}
        union all
        select l.id, 'staff', u.name, l.from_date, l.to_date, l.reason, l.created_at
        from staff_leaves l join users u on u.id = l.user_id where l.status = 'pending' and l.user_id <> ${a.userId}
      ) pending order by from_date, created_at limit 8`;
    const [counts] = await tx`
      select
        (select count(*)::int from exams e where e.status = 'draft' and exists
          (select 1 from exam_marks m join exam_papers p on p.id = m.paper_id where p.exam_id = e.id)) as draft_exams,
        (select count(*)::int from messages m where m.from_parent and m.created_at > coalesce(
          (select last_read_at from message_reads r where r.student_id = m.student_id and r.user_id = ${a.userId}), '-infinity')) as unread_messages,
        (select count(*)::int from sections se
          where not exists (select 1 from holidays h where h.date = ${today}) and extract(dow from ${today}::date) <> 0
            and exists (select 1 from students st where st.section_id = se.id and st.status = 'active')
            and not exists (select 1 from attendance at where at.section_id = se.id and at.date = ${today})) as unmarked_sections`;
    return {
      leaves: leaves.map(({ total: _total, createdAt: _createdAt, ...l }) => l),
      leaveTotal: leaves[0]?.total ?? 0,
      draftExams: can(a, 'exams.manage') ? counts.draftExams : 0,
      unreadMessages: can(a, 'messages.use') ? counts.unreadMessages : 0,
      unmarkedSections: can(a, 'attendance.mark_any') ? counts.unmarkedSections : 0,
    };
  }));

  app.get('/dashboard', {
    preHandler: requirePerm('dashboard.read'),
    schema: { tags: ['Dashboard'], summary: 'Role-aware dashboard: school KPIs, fee and attendance trends, teacher worklist' },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const s = await getSettings(tx, schoolId, ['school.timezone', 'attendance.low_threshold_percent']);
    const today = todayIn(s['school.timezone']);
    const monthStart = today.slice(0, 8) + '01';
    const out: Record<string, unknown> = { today };
    // School-wide figures are shared between users who may see them; personal ones are not cached.
    const cached = <T>(key: string, load: () => Promise<T>) => req.server.deps.cache.get(schoolId, `${key}:${today}`, load);

    // ── Attendance (everyone with attendance.read) ─────────────────────────
    if (can(a, 'attendance.read')) {
      const mine = !can(a, 'attendance.mark_any') && a.roleKey === 'teacher';
      out.attendance = await cached(`attendance:${mine ? a.userId : 'all'}:${s['attendance.low_threshold_percent']}`, async () => {
        const sections = await tx<any[]>`
          select se.id, se.name, c.name as class_name, c.grade,
            (select count(*)::int from students st where st.section_id = se.id and st.status = 'active') as total,
            (select count(*)::int from attendance at where at.section_id = se.id and at.date = ${today}) as marked,
            (select count(*)::int from attendance at where at.section_id = se.id and at.date = ${today} and at.status in ('P','L','H')) as present
          from sections se join classes c on c.id = se.class_id
          where ${mine ? tx`se.class_teacher_id = ${a.userId}` : tx`true`} order by c.grade, se.name`;
        const [holiday] = await tx`select name from holidays where date = ${today}`;
        const totals = sections.reduce((t, x) => ({ total: t.total + x.total, marked: t.marked + x.marked, present: t.present + x.present }), { total: 0, marked: 0, present: 0 });
        const trend = await tx`
          select a.date, round(100.0 * count(*) filter (where a.status in ('P','L','H')) / nullif(count(*), 0), 1) as percent
          from attendance a join sections se on se.id = a.section_id
          where a.date between ${addDays(today, -29)} and ${today} ${mine ? tx`and se.class_teacher_id = ${a.userId}` : tx``}
          group by a.date order by a.date`;
        const lowAttendance = await tx<any[]>`
          select st.id, st.first_name, st.last_name, c.name as class_name, se.name as section_name,
                 round(100.0 * count(*) filter (where a.status in ('P','L','H')) / count(*), 1) as percent
          from attendance a join students st on st.id = a.student_id join classes c on c.id = st.class_id join sections se on se.id = st.section_id
          where a.date between ${addDays(today, -29)} and ${today} and st.status = 'active' ${mine ? tx`and se.class_teacher_id = ${a.userId}` : tx``}
          group by st.id, c.name, c.grade, se.name having 100.0 * count(*) filter (where a.status in ('P','L','H')) / count(*) < ${s['attendance.low_threshold_percent']}
          order by percent limit 8`;
        return {
          holiday: holiday?.name ?? null,
          sectionsTotal: sections.length,
          sectionsMarked: sections.filter((x) => x.total > 0 && x.marked >= x.total).length,
          studentsMarked: totals.marked,
          studentsTotal: totals.total,
          presentPercent: totals.marked ? Math.round((1000 * totals.present) / totals.marked) / 10 : null,
          sections: sections.map(({ grade, ...x }) => x),
          trend,
          lowAttendance,
          lowThreshold: s['attendance.low_threshold_percent'],
        };
      });
    }

    // ── Students ──────────────────────────────────────────────────────────
    if (can(a, 'students.read')) {
      out.students = await cached('students', async () => {
        const [st] = await tx<any[]>`
          select count(*) filter (where status = 'active')::int as active,
                 count(*) filter (where status = 'active' and admitted_on >= ${monthStart})::int as new_this_month,
                 count(*) filter (where status = 'active' and gender = 'F')::int as girls,
                 count(*) filter (where status = 'active' and gender = 'M')::int as boys
          from students`;
        const byClass = await tx`
          select c.name, count(st.id)::int as students from classes c left join students st on st.class_id = c.id and st.status = 'active'
          group by c.id order by c.grade`;
        return { ...st, byClass };
      });
    }

    // ── Fees ──────────────────────────────────────────────────────────────
    if (can(a, 'fees.read')) {
      out.fees = await cached('fees', async () => {
        const [f] = await tx<any[]>`
          select
            (select coalesce(sum(amount_paise), 0) from payments where paid_at >= (${monthStart}::date::timestamp at time zone ${s['school.timezone']})) as collected_month_paise,
            (select coalesce(sum(amount_paise), 0) from payments where paid_at >= (${today}::date::timestamp at time zone ${s['school.timezone']})) as collected_today_paise,
            (select coalesce(sum(subtotal_paise + late_fee_paise - discount_paise - paid_paise), 0) from invoices where status in ('due','partial','overdue')) as outstanding_paise,
            (select coalesce(sum(subtotal_paise + late_fee_paise - discount_paise - paid_paise), 0) from invoices where status = 'overdue') as overdue_paise,
            (select count(distinct student_id)::int from invoices where status = 'overdue') as overdue_students,
            (select coalesce(sum(subtotal_paise + late_fee_paise - discount_paise), 0) from invoices where status <> 'cancelled' and issue_date >= ${monthStart}::date) as billed_month_paise`;
        const monthly = await tx`
          select to_char(m, 'YYYY-MM') as month, to_char(m, 'Mon') as label,
            coalesce(p.total, 0) as collected_paise
          from generate_series(date_trunc('month', ${today}::date::timestamp) - interval '5 months', date_trunc('month', ${today}::date::timestamp), interval '1 month') m
          left join (
            -- Payments are read once, not once per month.
            select date_trunc('month', paid_at at time zone ${s['school.timezone']}) as month_start, sum(amount_paise) as total from payments
            where paid_at >= ((date_trunc('month', ${today}::date::timestamp) - interval '5 months') at time zone ${s['school.timezone']}) group by 1
          ) p on p.month_start = m
          order by m`;
        const methods = await tx`select method, count(*)::int as count, sum(amount_paise) as amount_paise from payments where paid_at >= (${monthStart}::date::timestamp at time zone ${s['school.timezone']}) group by method order by amount_paise desc`;
        const recent = await tx`
          select p.id, p.receipt_no, p.amount_paise, p.method, p.paid_at, st.first_name, st.last_name, c.name as class_name
          from payments p join students st on st.id = p.student_id join classes c on c.id = st.class_id order by p.paid_at desc limit 6`;
        const defaulters = await tx`
          select st.id, st.first_name, st.last_name, c.name as class_name, se.name as section_name,
                 sum(i.subtotal_paise + i.late_fee_paise - i.discount_paise - i.paid_paise) as due_paise, min(i.due_date) as oldest_due
          from invoices i join students st on st.id = i.student_id join classes c on c.id = st.class_id join sections se on se.id = st.section_id
          where i.status = 'overdue' group by st.id, c.name, se.name order by due_paise desc limit 6`;
        return { ...f, monthly, methods, recent, defaulters };
      });
    }

    // ── Comms ─────────────────────────────────────────────────────────────
    const [{ unread }] = await tx<{ unread: number }[]>`select count(*)::int as unread from notifications where user_id = ${a.userId} and read_at is null`;
    const circulars = await tx`select id, title, priority, published_at from circulars order by published_at desc limit 4`;
    out.comms = { unreadNotifications: unread, circulars };
    return out;
  }));
};

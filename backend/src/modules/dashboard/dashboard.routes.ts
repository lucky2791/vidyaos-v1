import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf, can, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { addDays, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, asc, between, count, desc, eq, gte, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { orm, report } from '../../core/orm.js';
import { attendance, circulars, classes, holidays, invoices, notifications, payments, sections, students } from '../../db/schema.js';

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
    const leaves = await report<{ id: string; total: number; createdAt: Date } & Record<string, unknown>>(tx, sql`
      select *, count(*) over ()::int as total from (
        select l.id, 'student' as type, trim(st.first_name || ' ' || st.last_name) || ' · ' || c.name || '-' || se.name as title,
          l.from_date, l.to_date, l.reason, l.created_at
        from leave_requests l join students st on st.id = l.student_id join sections se on se.id = st.section_id join classes c on c.id = se.class_id
        where l.status = 'pending' and ${students ? sql`true` : sql`false`}
        union all
        select l.id, 'staff', u.name, l.from_date, l.to_date, l.reason, l.created_at
        from staff_leaves l join users u on u.id = l.user_id where l.status = 'pending' and l.user_id <> ${a.userId}
      ) pending order by from_date, created_at limit 8`);
    const [counts] = await report<{ draftExams: number; unreadMessages: number; unmarkedSections: number }>(tx, sql`
      select
        (select count(*)::int from exams e where e.status = 'draft' and exists
          (select 1 from exam_marks m join exam_papers p on p.id = m.paper_id where p.exam_id = e.id)) as draft_exams,
        (select count(*)::int from messages m where m.from_parent and m.created_at > coalesce(
          (select last_read_at from message_reads r where r.student_id = m.student_id and r.user_id = ${a.userId}), '-infinity')) as unread_messages,
        (select count(*)::int from sections se
          where not exists (select 1 from holidays h where h.date = ${today}) and extract(dow from ${today}::date) <> 0
            and exists (select 1 from students st where st.section_id = se.id and st.status = 'active')
            and not exists (select 1 from attendance at where at.section_id = se.id and at.date = ${today} and coalesce(at.client_op_id, '') not like 'machine:%')) as unmarked_sections`);
    return {
      leaves: leaves.map(({ total: _total, createdAt: _createdAt, ...l }) => l),
      leaveTotal: leaves[0]?.total ?? 0,
      draftExams: can(a, 'exams.manage') ? counts!.draftExams : 0,
      unreadMessages: can(a, 'messages.use') ? counts!.unreadMessages : 0,
      unmarkedSections: can(a, 'attendance.mark_any') ? counts!.unmarkedSections : 0,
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
        const q = orm(tx);
        const marksToday = (where?: SQL) => sql<number>`${q.select({ n: count() }).from(attendance).where(and(eq(attendance.sectionId, sections.id), eq(attendance.date, today), where))}`.mapWith(Number);
        const attended = sql`count(*) filter (where ${attendance.status} in ('P','L','H'))`;
        const own = mine ? eq(sections.classTeacherId, a.userId) : undefined;
        const lastMonth = between(attendance.date, addDays(today, -29), today);
        const perSection = await q.select({
          id: sections.id, name: sections.name, className: sql<string>`${classes.name}`, grade: classes.grade,
          total: sql<number>`${q.select({ n: count() }).from(students).where(and(eq(students.sectionId, sections.id), eq(students.status, 'active')))}`.mapWith(Number),
          marked: marksToday(),
          present: marksToday(inArray(attendance.status, ['P', 'L', 'H'])),
        }).from(sections).innerJoin(classes, eq(classes.id, sections.classId)).where(own).orderBy(asc(classes.grade), asc(sections.name));
        const [holiday] = await q.select({ name: holidays.name }).from(holidays).where(eq(holidays.date, today));
        const totals = perSection.reduce((t, x) => ({ total: t.total + x.total, marked: t.marked + x.marked, present: t.present + x.present }), { total: 0, marked: 0, present: 0 });
        const trend = await q.select({ date: attendance.date, percent: sql<number>`round(100.0 * ${attended} / nullif(count(*), 0), 1)` })
          .from(attendance).innerJoin(sections, eq(sections.id, attendance.sectionId))
          .where(and(lastMonth, own)).groupBy(attendance.date).orderBy(asc(attendance.date));
        const percent = sql<number>`round(100.0 * ${attended} / count(*), 1)`;
        const lowAttendance = await q.select({
          id: students.id, firstName: students.firstName, lastName: students.lastName, className: classes.name, sectionName: sections.name, percent,
        }).from(attendance)
          .innerJoin(students, eq(students.id, attendance.studentId))
          .innerJoin(classes, eq(classes.id, students.classId))
          .innerJoin(sections, eq(sections.id, students.sectionId))
          .where(and(lastMonth, eq(students.status, 'active'), own))
          .groupBy(students.id, classes.name, classes.grade, sections.name)
          .having(sql`100.0 * ${attended} / count(*) < ${s['attendance.low_threshold_percent']}`)
          .orderBy(asc(percent)).limit(8);
        return {
          holiday: holiday?.name ?? null,
          sectionsTotal: perSection.length,
          sectionsMarked: perSection.filter((x) => x.total > 0 && x.marked >= x.total).length,
          studentsMarked: totals.marked,
          studentsTotal: totals.total,
          presentPercent: totals.marked ? Math.round((1000 * totals.present) / totals.marked) / 10 : null,
          sections: perSection.map(({ grade: _grade, ...x }) => x),
          trend,
          lowAttendance,
          lowThreshold: s['attendance.low_threshold_percent'],
        };
      });
    }

    // ── Students ──────────────────────────────────────────────────────────
    if (can(a, 'students.read')) {
      out.students = await cached('students', async () => {
        const q = orm(tx);
        const active = (where?: SQL) => sql<number>`count(*) filter (where ${and(eq(students.status, 'active'), where)})::int`;
        const [st] = await q.select({
          active: active(), newThisMonth: active(gte(students.admittedOn, monthStart)), girls: active(eq(students.gender, 'F')), boys: active(eq(students.gender, 'M')),
        }).from(students);
        const byClass = await q.select({ name: classes.name, students: sql<number>`count(${students.id})::int` })
          .from(classes).leftJoin(students, and(eq(students.classId, classes.id), eq(students.status, 'active')))
          .groupBy(classes.id).orderBy(asc(classes.grade));
        return { ...st, byClass };
      });
    }

    // ── Fees ──────────────────────────────────────────────────────────────
    if (can(a, 'fees.read')) {
      out.fees = await cached('fees', async () => {
        const q = orm(tx);
        const [f] = await report<Record<string, number>>(tx, sql`
          select
            (select coalesce(sum(amount_paise), 0) from payments where paid_at >= (${monthStart}::date::timestamp at time zone ${s['school.timezone']})) as collected_month_paise,
            (select coalesce(sum(amount_paise), 0) from payments where paid_at >= (${today}::date::timestamp at time zone ${s['school.timezone']})) as collected_today_paise,
            (select coalesce(sum(subtotal_paise + late_fee_paise - discount_paise - paid_paise), 0) from invoices where status in ('due','partial','overdue')) as outstanding_paise,
            (select coalesce(sum(subtotal_paise + late_fee_paise - discount_paise - paid_paise), 0) from invoices where status = 'overdue') as overdue_paise,
            (select count(distinct student_id)::int from invoices where status = 'overdue') as overdue_students,
            (select coalesce(sum(subtotal_paise + late_fee_paise - discount_paise), 0) from invoices where status <> 'cancelled' and issue_date >= ${monthStart}::date) as billed_month_paise`);
        const monthly = await report(tx, sql`
          select to_char(m, 'YYYY-MM') as month, to_char(m, 'Mon') as label,
            coalesce(p.total, 0) as collected_paise
          from generate_series(date_trunc('month', ${today}::date::timestamp) - interval '5 months', date_trunc('month', ${today}::date::timestamp), interval '1 month') m
          left join (
            -- Payments are read once, not once per month.
            select date_trunc('month', paid_at at time zone ${s['school.timezone']}) as month_start, sum(amount_paise) as total from payments
            where paid_at >= ((date_trunc('month', ${today}::date::timestamp) - interval '5 months') at time zone ${s['school.timezone']}) group by 1
          ) p on p.month_start = m
          order by m`);
        const sum = sql<number>`sum(${payments.amountPaise})`.mapWith(Number);
        const methods = await q.select({ method: payments.method, count: sql<number>`count(*)::int`, amountPaise: sum }).from(payments)
          .where(gte(payments.paidAt, sql`(${monthStart}::date::timestamp at time zone ${s['school.timezone']})`))
          .groupBy(payments.method).orderBy(desc(sum));
        const recent = await q.select({
          id: payments.id, receiptNo: payments.receiptNo, amountPaise: payments.amountPaise, method: payments.method, paidAt: payments.paidAt,
          firstName: students.firstName, lastName: students.lastName, className: classes.name,
        }).from(payments)
          .innerJoin(students, eq(students.id, payments.studentId))
          .innerJoin(classes, eq(classes.id, students.classId))
          .orderBy(desc(payments.paidAt)).limit(6);
        const owed = sql<number>`sum(${invoices.subtotalPaise} + ${invoices.lateFeePaise} - ${invoices.discountPaise} - ${invoices.paidPaise})`.mapWith(Number);
        const defaulters = await q.select({
          id: students.id, firstName: students.firstName, lastName: students.lastName, className: classes.name, sectionName: sections.name,
          duePaise: owed, oldestDue: sql<string>`min(${invoices.dueDate})`,
        }).from(invoices)
          .innerJoin(students, eq(students.id, invoices.studentId))
          .innerJoin(classes, eq(classes.id, students.classId))
          .innerJoin(sections, eq(sections.id, students.sectionId))
          .where(eq(invoices.status, 'overdue'))
          .groupBy(students.id, classes.name, sections.name).orderBy(desc(owed)).limit(6);
        return { ...f, monthly, methods, recent, defaulters };
      });
    }

    // ── Comms ─────────────────────────────────────────────────────────────
    const q = orm(tx);
    const unread = await q.$count(notifications, and(eq(notifications.userId, a.userId), isNull(notifications.readAt)));
    const latest = await q.select({ id: circulars.id, title: circulars.title, priority: circulars.priority, publishedAt: circulars.publishedAt })
      .from(circulars).orderBy(desc(circulars.publishedAt)).limit(4);
    out.comms = { unreadNotifications: unread, circulars: latest };
    return out;
  }));
};

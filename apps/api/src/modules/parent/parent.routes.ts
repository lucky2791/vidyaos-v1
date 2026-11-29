import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { authOf, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { forbidden, notFound } from '../../core/errors.js';
import { todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { studentMonth } from '../attendance/attendance.routes.js';
import { visibleTo } from '../comms/audience.js';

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
      const s = await getSettings(tx, schoolOf(req), ['school.timezone', 'payments.online_enabled', 'attendance.low_threshold_percent']);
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
      const circulars = await tx`
        select c.id, c.title, left(c.body, 140) as preview, c.priority, c.published_at, r.read_at
        from circulars c left join circular_reads r on r.circular_id = c.id and r.user_id = ${a.userId}
        where ${visibleTo(tx, a)} order by c.published_at desc limit 3`;
      const [{ unread }] = await tx<{ unread: number }[]>`select count(*)::int as unread from notifications where user_id = ${a.userId} and read_at is null`;
      const [holiday] = await tx`select name from holidays where date = ${today}`;
      return { today, holiday: holiday?.name ?? null, onlinePayments: s['payments.online_enabled'], lowThreshold: s['attendance.low_threshold_percent'], children, circulars, unreadNotifications: unread };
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

  app.get('/parent/payments', { schema: { tags, summary: 'Payment history for all my children' } },
    async (req) => withTenant(req, (tx) => tx`
      select p.id, p.receipt_no, p.amount_paise, p.method, p.paid_at, i.number as invoice_number, i.period_label,
             st.id as student_id, st.first_name, st.last_name
      from payments p join invoices i on i.id = p.invoice_id join students st on st.id = p.student_id
      join guardians g on g.student_id = st.id and g.user_id = ${authOf(req).userId}
      order by p.paid_at desc limit 100`));
};

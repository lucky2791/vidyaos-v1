import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { assertStaff } from '../../core/ownership.js';
import { audit, enqueue, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';

const id = z.object({ id: z.string().uuid() });
const section = z.object({ sectionId: z.string().uuid() });

/** The class teacher of the section, or someone with the school-wide permission given. */
async function headOf(tx: Tx, a: AuthContext, sectionId: string, orPerm: string) {
  const [s] = await tx<{ classTeacherId: string | null; label: string }[]>`
    select se.class_teacher_id, c.name || '-' || se.name as label from sections se join classes c on c.id = se.class_id where se.id = ${sectionId}`;
  if (!s) throw notFound('Section');
  if (s.classTeacherId !== a.userId && !a.permissions.has(orPerm)) throw forbidden('Only the class teacher can do this.');
  return s;
}

const sectionOfStudent = async (tx: Tx, studentId: string) => {
  const [s] = await tx<{ sectionId: string }[]>`select section_id from students where id = ${studentId}`;
  if (!s) throw notFound('Student');
  return s.sectionId;
};

export const teacherRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Teachers'];

  app.get('/teacher/sections', { schema: { tags, summary: 'Sections I am class teacher of' } },
    async (req) => withTenant(req, (tx) => tx`
      select se.id, c.name || '-' || se.name as label from sections se join classes c on c.id = se.class_id
      where se.class_teacher_id = ${authOf(req).userId} order by c.grade, se.name`));

  // ── A notice to the parents of my section ───────────────────────────────
  app.post('/teacher/notices', {
    preHandler: requirePerm('attendance.mark', 'circulars.write'),
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    schema: { tags, summary: 'Send a notice to the parents of one section (its class teacher)', body: section.extend({ title: z.string().trim().min(3).max(140), body: z.string().trim().min(3).max(4000), priority: z.enum(['normal', 'important']).default('normal') }) },
  }, async (req, reply) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      const s = await headOf(tx, a, b.sectionId, 'circulars.write');
      const [c] = await tx<{ id: string }[]>`insert into circulars (school_id, title, body, audience, section_ids, priority, created_by)
        values (${schoolId}, ${b.title}, ${b.body}, 'sections', ${[b.sectionId]}, ${b.priority}, ${a.userId}) returning id`;
      await tx`insert into circular_reads (circular_id, user_id, school_id) values (${c!.id}, ${a.userId}, ${schoolId})`;
      await enqueue(tx, schoolId, 'circular.published', { circularId: c!.id });
      await audit(tx, req, { schoolId, userId: a.userId, action: 'circular.published', entity: 'circular', entityId: c!.id, meta: { audience: 'sections', section: s.label } });
      return c!;
    });
    return reply.status(201).send(row);
  });

  // ── Report card remarks ─────────────────────────────────────────────────
  app.get('/teacher/exams/:id/remarks', { preHandler: requirePerm('marks.enter', 'exams.manage'), schema: { tags, summary: 'Remarks of a section for one exam', params: id, querystring: section } },
    async (req) => withTenant(req, async (tx) => {
      await headOf(tx, authOf(req), req.query.sectionId, 'exams.manage');
      return tx`select st.id as student_id, st.first_name, st.last_name, st.roll_no, coalesce(r.remark, '') as remark
        from students st left join exam_remarks r on r.student_id = st.id and r.exam_id = ${req.params.id}
        where st.section_id = ${req.query.sectionId} and st.status = 'active' order by st.roll_no nulls last, st.first_name`;
    }));

  app.put('/teacher/exams/:id/remarks', {
    preHandler: requirePerm('marks.enter', 'exams.manage'),
    schema: { tags, summary: 'Save remarks (an empty remark removes it)', params: id, body: section.extend({ remarks: z.array(z.object({ studentId: z.string().uuid(), remark: z.string().trim().max(200) })).min(1).max(200) }) },
  }, async (req) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    return withTenant(req, async (tx) => {
      await headOf(tx, a, req.body.sectionId, 'exams.manage');
      const [exam] = await tx`select 1 from exams where id = ${req.params.id}`;
      if (!exam) throw notFound('Exam');
      const inSection = new Set((await tx<{ id: string }[]>`select id from students where section_id = ${req.body.sectionId}`).map((s) => s.id));
      for (const r of req.body.remarks) {
        if (!inSection.has(r.studentId)) throw badRequest('Some students do not belong to this section.');
        if (!r.remark) await tx`delete from exam_remarks where exam_id = ${req.params.id} and student_id = ${r.studentId}`;
        else await tx`insert into exam_remarks (exam_id, student_id, school_id, remark, entered_by) values (${req.params.id}, ${r.studentId}, ${schoolId}, ${r.remark}, ${a.userId})
          on conflict (exam_id, student_id) do update set remark = excluded.remark, entered_by = excluded.entered_by`;
      }
      return { saved: req.body.remarks.length };
    });
  });

  // ── Notes about a student, for staff only ───────────────────────────────
  app.get('/teacher/students/:id/notes', { preHandler: requirePerm('students.read'), schema: { tags, summary: 'Notes about a student (class teacher, principal, administrator)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      await headOf(tx, authOf(req), await sectionOfStudent(tx, req.params.id), 'attendance.mark_any');
      return tx`select n.id, n.body, n.created_at, u.name as author from student_notes n left join users u on u.id = n.created_by
        where n.student_id = ${req.params.id} order by n.created_at desc limit 100`;
    }));

  app.post('/teacher/students/:id/notes', { preHandler: requirePerm('students.read'), schema: { tags, summary: 'Add a note', params: id, body: z.object({ body: z.string().trim().min(3).max(1000) }) } },
    async (req, reply) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        await headOf(tx, a, await sectionOfStudent(tx, req.params.id), 'attendance.mark_any');
        const [n] = await tx<{ id: string }[]>`insert into student_notes (school_id, student_id, body, created_by) values (${schoolId}, ${req.params.id}, ${req.body.body}, ${a.userId}) returning id`;
        return n!;
      });
      return reply.status(201).send(row);
    });

  // ── Substitutes ─────────────────────────────────────────────────────────
  app.get('/teacher/substitutions', { preHandler: requirePerm('timetable.manage', 'attendance.mark'), schema: { tags, summary: 'Substitutions of a day; teachers see their own', querystring: z.object({ date: isoDate.optional() }) } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const s = await getSettings(tx, schoolOf(req), ['school.timezone']);
      const date = req.query.date ?? todayIn(s['school.timezone']);
      const manage = a.permissions.has('timetable.manage');
      const items = await tx`
        select x.id, x.period_id, p.label as period, x.section_id, c.name || '-' || se.name as section_label, x.teacher_id, u.name as teacher_name
        from substitutions x join timetable_periods p on p.id = x.period_id join sections se on se.id = x.section_id join classes c on c.id = se.class_id join users u on u.id = x.teacher_id
        where x.on_date = ${date} ${manage ? tx`` : tx`and x.teacher_id = ${a.userId}`} order by p.number, c.grade`;
      return { date, canManage: manage, items };
    }));

  app.get('/teacher/absent-periods', { preHandler: requirePerm('timetable.manage'), schema: { tags, summary: 'The periods of one teacher on a date, and who is free in each', querystring: z.object({ teacherId: z.string().uuid(), date: isoDate }) } },
    async (req) => withTenant(req, async (tx) => {
      const { teacherId, date } = req.query;
      const day = new Date(`${date}T00:00:00Z`).getUTCDay();
      const periods = await tx<{ periodId: string; period: string; sectionId: string; sectionLabel: string; subject: string }[]>`
        select e.period_id, p.label as period, e.section_id, c.name || '-' || se.name as section_label, e.subject
        from timetable_entries e join timetable_periods p on p.id = e.period_id join sections se on se.id = e.section_id join classes c on c.id = se.class_id
        where e.teacher_id = ${teacherId} and e.day = ${day} order by p.number`;
      const out = [];
      for (const p of periods) {
        const free = await tx`select u.id, u.name from users u join roles r on r.id = u.role_id
          where u.status = 'active' and 'attendance.mark' = any(r.permissions) and u.id <> ${teacherId}
            and not exists (select 1 from timetable_entries e where e.teacher_id = u.id and e.day = ${day} and e.period_id = ${p.periodId})
            and not exists (select 1 from substitutions x where x.teacher_id = u.id and x.on_date = ${date} and x.period_id = ${p.periodId})
          order by u.name limit 40`;
        out.push({ ...p, free });
      }
      return out;
    }));

  app.post('/teacher/substitutions', {
    preHandler: requirePerm('timetable.manage'),
    schema: { tags, summary: 'Ask a teacher to take a period; they may also mark that section\'s attendance that day', body: z.object({ date: isoDate, periodId: z.string().uuid(), sectionId: z.string().uuid(), teacherId: z.string().uuid() }) },
  }, async (req, reply) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      await assertStaff(tx, b.teacherId, 'Teacher');
      const [info] = await tx<{ period: string; label: string }[]>`
        select p.label as period, c.name || '-' || se.name as label from timetable_periods p, sections se join classes c on c.id = se.class_id where p.id = ${b.periodId} and se.id = ${b.sectionId}`;
      if (!info) throw notFound('Period or section');
      const day = new Date(`${b.date}T00:00:00Z`).getUTCDay();
      const [busy] = await tx`select 1 from timetable_entries where teacher_id = ${b.teacherId} and day = ${day} and period_id = ${b.periodId}
        union all select 1 from substitutions where teacher_id = ${b.teacherId} and on_date = ${b.date} and period_id = ${b.periodId} and section_id <> ${b.sectionId}`;
      if (busy) throw conflict('This teacher already has a class in that period.');
      const [x] = await tx<{ id: string }[]>`insert into substitutions (school_id, on_date, period_id, section_id, teacher_id, created_by)
        values (${schoolId}, ${b.date}, ${b.periodId}, ${b.sectionId}, ${b.teacherId}, ${a.userId})
        on conflict (on_date, period_id, section_id) do update set teacher_id = excluded.teacher_id returning id`;
      await enqueue(tx, schoolId, 'notify', { userIds: [b.teacherId], kind: 'substitution', title: `Substitute class on ${b.date}`, body: `${info.period}: ${info.label}`, link: '/timetable' });
      return x!;
    });
    return reply.status(201).send(row);
  });

  app.delete('/teacher/substitutions/:id', { preHandler: requirePerm('timetable.manage'), schema: { tags, summary: 'Remove a substitution', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [gone] = await tx`delete from substitutions where id = ${req.params.id} returning id`;
      if (!gone) throw notFound('Substitution');
      return { ok: true };
    }));
};

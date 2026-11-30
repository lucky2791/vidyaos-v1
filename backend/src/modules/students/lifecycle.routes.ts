import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { audit, isoDate, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { schoolHead, withLogo } from '../schools/branding.js';
import { admitCardsPdf, certificatePdf, idCardsPdf, type CertificateData } from './documents.js';

const id = z.object({ id: z.string().uuid() });
const TITLES = { transfer: ['Transfer Certificate', 'TC'], bonafide: ['Bonafide Certificate', 'BON'], character: ['Character Certificate', 'CHR'] } as const;

const sendPdf = (reply: FastifyReply, name: string, pdf: Buffer) =>
  reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `inline; filename="${name}.pdf"`).send(pdf);

async function today(tx: Tx, schoolId: string) {
  const s = await getSettings(tx, schoolId, ['school.timezone']);
  return todayIn(s['school.timezone']);
}

export const lifecycleRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Students'];
  const write = requirePerm('students.write');

  // ── Year-end promotion ────────────────────────────────────────────────────
  app.post('/students/promote', {
    preHandler: write,
    schema: {
      tags, summary: 'Close the current year for a section: move its students up, hold some back, or mark them passed out',
      body: z.object({ fromSectionId: z.string().uuid(), toSectionId: z.string().uuid().nullable(), keepBackIds: z.array(z.string().uuid()).max(200).default([]) }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const { fromSectionId, toSectionId, keepBackIds } = req.body;
    if (fromSectionId === toSectionId) throw badRequest('Choose a different section to move to.');
    return withTenant(req, async (tx) => {
      // One promotion at a time per school.
      await tx`select pg_advisory_xact_lock(hashtext('promotion'), hashtext(${schoolId}))`;
      const [year] = await tx<{ id: string }[]>`select id from academic_years where is_current`;
      if (!year) throw badRequest('Set a current academic year first.');
      const [from] = await tx`select id from sections where id = ${fromSectionId}`;
      if (!from) throw notFound('Section');
      const [to] = toSectionId ? await tx<{ id: string; classId: string }[]>`select id, class_id from sections where id = ${toSectionId}` : [];
      if (toSectionId && !to) throw notFound('Section to move to');

      // Students already dealt with this year (including those who have just arrived here) are left alone.
      const students = await tx<{ id: string; classId: string; rollNo: number | null }[]>`
        select st.id, st.class_id, st.roll_no from students st where st.section_id = ${fromSectionId} and st.status = 'active'
          and not exists (select 1 from student_history h where h.student_id = st.id and h.academic_year_id = ${year.id}) for update`;
      if (!students.length) throw conflict('No one here is waiting to be promoted for this year.');

      const batchId = randomUUID();
      const held = new Set(keepBackIds);
      const moving = students.filter((s) => !held.has(s.id));
      await tx`insert into student_history ${tx(students.map((s) => ({
        school_id: schoolId, student_id: s.id, academic_year_id: year.id, class_id: s.classId, section_id: fromSectionId, roll_no: s.rollNo,
        result: held.has(s.id) ? 'detained' : to ? 'promoted' : 'passed_out', batch_id: batchId, created_by: authOf(req).userId,
      })) as any)}`;
      if (moving.length) {
        const ids = moving.map((s) => s.id);
        // Roll numbers belong to the old class.
        if (to) await tx`update students set class_id = ${to.classId}, section_id = ${to.id}, roll_no = null where id in ${tx(ids)}`;
        else await tx`update students set status = 'alumni' where id in ${tx(ids)}`;
      }
      const result = { batchId, moved: to ? moving.length : 0, passedOut: to ? 0 : moving.length, heldBack: students.length - moving.length };
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'students.promoted', entity: 'section', entityId: fromSectionId, meta: { ...result, toSectionId } });
      return result;
    });
  });

  app.get('/students/promotions', { preHandler: write, schema: { tags, summary: 'Promotions made in the current academic year, newest first' } },
    async (req) => withTenant(req, (tx) => tx`
      select h.batch_id, c.name || '-' || se.name as from_label, count(*)::int as students,
        count(*) filter (where h.result = 'detained')::int as held_back, min(h.created_at) as at
      from student_history h join academic_years y on y.id = h.academic_year_id and y.is_current
      join sections se on se.id = h.section_id join classes c on c.id = h.class_id
      group by h.batch_id, c.name, se.name order by min(h.created_at) desc`));

  app.post('/students/promotions/:id/undo', { preHandler: write, schema: { tags, summary: 'Put one promotion back as it was', params: id } },
    async (req) => {
      const schoolId = schoolOf(req);
      return withTenant(req, async (tx) => {
        const rows = await tx<{ studentId: string; classId: string; sectionId: string; rollNo: number | null; result: string; createdAt: string }[]>`
          select student_id, class_id, section_id, roll_no, result, created_at from student_history where batch_id = ${req.params.id}`;
        if (!rows.length) throw notFound('Promotion');
        for (const r of rows) {
          await tx`update students set class_id = ${r.classId}, section_id = ${r.sectionId}, roll_no = ${r.rollNo},
            status = ${r.result === 'passed_out' ? tx`'active'` : tx`status`} where id = ${r.studentId}`;
        }
        await tx`delete from student_history where batch_id = ${req.params.id}`;
        await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'students.promotion_undone', entity: 'section', entityId: rows[0]!.sectionId, meta: { count: rows.length } });
        return { restored: rows.length };
      });
    });

  // ── Certificates ──────────────────────────────────────────────────────────
  app.get('/students/:id/certificates', { preHandler: write, schema: { tags, summary: 'Certificates issued to a student', params: id } },
    async (req) => withTenant(req, (tx) => tx`select id, kind, number, issued_on from certificates where student_id = ${req.params.id} order by created_at desc`));

  app.post('/students/:id/certificates', {
    preHandler: write,
    schema: {
      tags, summary: 'Issue a transfer, bonafide or character certificate', params: id,
      body: z.object({
        kind: z.enum(['transfer', 'bonafide', 'character']), leavingDate: isoDate.optional(), reason: z.string().trim().max(120).default(''),
        conduct: z.string().trim().max(60).default('Good'), purpose: z.string().trim().max(120).default(''),
        /** A transfer certificate is refused while fees are unpaid unless this is set. */
        allowDues: z.boolean().default(false),
      }),
    },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      const [st] = await tx<any[]>`
        select st.*, c.name as class_name, se.name as section_name,
          (select u.name from guardians g join users u on u.id = g.user_id where g.student_id = st.id and g.relation = 'Father' limit 1) as father,
          (select u.name from guardians g join users u on u.id = g.user_id where g.student_id = st.id and g.relation = 'Mother' limit 1) as mother,
          (select u.name from guardians g join users u on u.id = g.user_id where g.student_id = st.id order by g.is_primary desc limit 1) as guardian,
          coalesce((select sum(subtotal_paise + late_fee_paise - discount_paise - paid_paise) from invoices where student_id = st.id and status in ('due','partial','overdue')), 0)::bigint as due_paise
        from students st join classes c on c.id = st.class_id join sections se on se.id = st.section_id where st.id = ${req.params.id} for update of st`;
      if (!st) throw notFound('Student');
      if (b.kind === 'transfer') {
        const [had] = await tx`select 1 from certificates where student_id = ${st.id} and kind = 'transfer'`;
        if (had) throw conflict('A transfer certificate has already been issued. Print the same one again.');
        if (st.duePaise > 0 && !b.allowDues) throw conflict(`Fees of ₹${(st.duePaise / 100).toLocaleString('en-IN')} are unpaid. Collect them, or confirm that the certificate is to be issued anyway.`);
      }
      const day = await today(tx, schoolId);
      const [title, prefix] = TITLES[b.kind];
      const [{ n }] = await tx<{ n: number }[]>`select next_number(${schoolId}, ${`certificate:${b.kind}:${day.slice(0, 4)}`}) as n`;
      const number = `${prefix}-${day.slice(0, 4)}-${String(n).padStart(4, '0')}`;
      const data: CertificateData = {
        title, name: `${st.firstName} ${st.lastName}`.trim(), admissionNo: st.admissionNo, gender: st.gender, dob: st.dob,
        father: st.father ?? st.guardian ?? '', mother: st.mother ?? '', className: `${st.className} - ${st.sectionName}`,
        admittedOn: st.admittedOn, category: st.category ?? '', apaarId: st.apaarId ?? '', pen: st.pen ?? '',
        leavingDate: b.kind === 'transfer' ? b.leavingDate ?? day : '', reason: b.reason, conduct: b.conduct, purpose: b.purpose,
        duesNote: b.kind === 'transfer' ? (st.duePaise > 0 ? 'Fees outstanding' : 'No dues') : '',
      };
      const [c] = await tx<{ id: string }[]>`insert into certificates (school_id, student_id, kind, number, issued_on, data, issued_by)
        values (${schoolId}, ${st.id}, ${b.kind}, ${number}, ${day}, ${tx.json(data as any)}, ${authOf(req).userId}) returning id`;
      if (b.kind === 'transfer') await tx`update students set status = 'inactive' where id = ${st.id}`;
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'certificate.issued', entity: 'student', entityId: st.id, meta: { kind: b.kind, number, duesPaise: st.duePaise } });
      return { id: c!.id, number };
    });
    return reply.status(201).send(row);
  });

  app.get('/certificates/:id.pdf', { preHandler: write, schema: { tags, summary: 'Print a certificate', params: id } }, async (req, reply) => {
    const found = await withTenant(req, async (tx) => {
      const [c] = await tx<{ number: string; issuedOn: string; data: CertificateData }[]>`select number, issued_on, data from certificates where id = ${req.params.id}`;
      if (!c) throw notFound('Certificate');
      return { ...c, school: await schoolHead(tx, schoolOf(req)) };
    });
    await withLogo(req.server.deps.db, req.server.deps.config, found.school);
    return sendPdf(reply, found.number, await certificatePdf(found.school, found.number, found.issuedOn, found.data));
  });

  // ── Identity cards ────────────────────────────────────────────────────────
  app.get('/students/id-cards.pdf', { preHandler: write, schema: { tags, summary: 'Identity cards of a section, eight to a page', querystring: z.object({ sectionId: z.string().uuid() }) } }, async (req, reply) => {
    const found = await withTenant(req, async (tx) => {
      const students = await tx<any[]>`
        select st.first_name, st.last_name, st.admission_no, st.roll_no, st.dob, st.blood_group, st.address, c.name as class_name, se.name as section_name,
          pg.name as guardian, pg.phone
        from students st join classes c on c.id = st.class_id join sections se on se.id = st.section_id
        left join lateral (select u.name, u.phone from guardians g join users u on u.id = g.user_id where g.student_id = st.id order by g.is_primary desc limit 1) pg on true
        where st.section_id = ${req.query.sectionId} and st.status = 'active' order by st.roll_no nulls last, st.first_name`;
      if (!students.length) throw badRequest('This section has no students.');
      const [year] = await tx<{ name: string }[]>`select name from academic_years where is_current`;
      return { students, year: year?.name ?? '', school: await schoolHead(tx, schoolOf(req)) };
    });
    await withLogo(req.server.deps.db, req.server.deps.config, found.school);
    return sendPdf(reply, 'id-cards', await idCardsPdf(found.school, found.year, found.students));
  });

  app.get('/exams/:id/admit-cards.pdf', { preHandler: requirePerm('exams.manage'), schema: { tags: ['Exams'], summary: 'Admit cards of a section', params: id, querystring: z.object({ sectionId: z.string().uuid() }) } }, async (req, reply) => {
    const found = await withTenant(req, async (tx) => {
      const [exam] = await tx<{ name: string }[]>`select name from exams where id = ${req.params.id}`;
      if (!exam) throw notFound('Exam');
      const subjects = await tx<{ subject: string }[]>`select p.subject from exam_papers p join sections se on se.class_id = p.class_id where p.exam_id = ${req.params.id} and se.id = ${req.query.sectionId} order by p.subject`;
      if (!subjects.length) throw badRequest('Add the subjects of this class to the exam first.');
      const students = await tx<any[]>`select st.first_name, st.last_name, st.admission_no, st.roll_no, c.name as class_name, se.name as section_name
        from students st join classes c on c.id = st.class_id join sections se on se.id = st.section_id where st.section_id = ${req.query.sectionId} and st.status = 'active' order by st.roll_no nulls last, st.first_name`;
      if (!students.length) throw badRequest('This section has no students.');
      return { exam: exam.name, subjects: subjects.map((s) => s.subject), students, school: await schoolHead(tx, schoolOf(req)) };
    });
    await withLogo(req.server.deps.db, req.server.deps.config, found.school);
    return sendPdf(reply, 'admit-cards', await admitCardsPdf(found.school, found.exam, found.subjects, found.students));
  });
};

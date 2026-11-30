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
import { and, asc, desc, eq, getTableColumns, inArray, notExists, sql, type SQL } from 'drizzle-orm';
import { orm, report } from '../../core/orm.js';
import { academicYears, certificates, classes, examPapers, exams, guardians, invoices, sections, studentHistory, students, users } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
const TITLES = { transfer: ['Transfer Certificate', 'TC'], bonafide: ['Bonafide Certificate', 'BON'], character: ['Character Certificate', 'CHR'] } as const;

const sendPdf = (reply: FastifyReply, name: string, pdf: Buffer) =>
  reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `inline; filename="${name}.pdf"`).send(pdf);

async function today(tx: Tx, schoolId: string) {
  const s = await getSettings(tx, schoolId, ['school.timezone']);
  return todayIn(s['school.timezone']);
}

// Printed on identity and admit cards.
const cardColumns = {
  firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, rollNo: students.rollNo,
  className: classes.name, sectionName: sections.name,
};
const inSection = (sectionId: string) => and(eq(students.sectionId, sectionId), eq(students.status, 'active'));
const byRoll = [sql`${students.rollNo} nulls last`, asc(students.firstName)];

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
      await report(tx, sql`select pg_advisory_xact_lock(hashtext('promotion'), hashtext(${schoolId}))`);
      const q = orm(tx);
      const [year] = await q.select({ id: academicYears.id }).from(academicYears).where(eq(academicYears.isCurrent, true));
      if (!year) throw badRequest('Set a current academic year first.');
      const [from] = await q.select({ id: sections.id }).from(sections).where(eq(sections.id, fromSectionId));
      if (!from) throw notFound('Section');
      const [to] = toSectionId ? await q.select({ id: sections.id, classId: sections.classId }).from(sections).where(eq(sections.id, toSectionId)) : [];
      if (toSectionId && !to) throw notFound('Section to move to');

      // Students already dealt with this year (including those who have just arrived here) are left alone.
      const dealtWith = q.select({ one: sql`1` }).from(studentHistory)
        .where(and(eq(studentHistory.studentId, students.id), eq(studentHistory.academicYearId, year.id)));
      const waiting = await q.select({ id: students.id, classId: students.classId, rollNo: students.rollNo }).from(students)
        .where(and(eq(students.sectionId, fromSectionId), eq(students.status, 'active'), notExists(dealtWith)))
        .for('update');
      if (!waiting.length) throw conflict('No one here is waiting to be promoted for this year.');

      const batchId = randomUUID();
      const held = new Set(keepBackIds);
      const moving = waiting.filter((s) => !held.has(s.id));
      await q.insert(studentHistory).values(waiting.map((s) => ({
        schoolId, studentId: s.id, academicYearId: year.id, classId: s.classId, sectionId: fromSectionId, rollNo: s.rollNo,
        result: held.has(s.id) ? 'detained' : to ? 'promoted' : 'passed_out', batchId, createdBy: authOf(req).userId,
      })));
      if (moving.length) {
        const ids = moving.map((s) => s.id);
        // Roll numbers belong to the old class.
        if (to) await q.update(students).set({ classId: to.classId, sectionId: to.id, rollNo: null }).where(inArray(students.id, ids));
        else await q.update(students).set({ status: 'alumni' }).where(inArray(students.id, ids));
      }
      const result = { batchId, moved: to ? moving.length : 0, passedOut: to ? 0 : moving.length, heldBack: waiting.length - moving.length };
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'students.promoted', entity: 'section', entityId: fromSectionId, meta: { ...result, toSectionId } });
      return result;
    });
  });

  app.get('/students/promotions', { preHandler: write, schema: { tags, summary: 'Promotions made in the current academic year, newest first' } },
    async (req) => withTenant(req, (tx) => {
      const first = sql<Date>`min(${studentHistory.createdAt})`;
      return orm(tx).select({
        batchId: studentHistory.batchId, fromLabel: sql<string>`${classes.name} || '-' || ${sections.name}`, students: sql<number>`count(*)::int`,
        heldBack: sql<number>`count(*) filter (where ${studentHistory.result} = 'detained')::int`, at: first.mapWith(studentHistory.createdAt),
      }).from(studentHistory)
        .innerJoin(academicYears, and(eq(academicYears.id, studentHistory.academicYearId), eq(academicYears.isCurrent, true)))
        .innerJoin(sections, eq(sections.id, studentHistory.sectionId))
        .innerJoin(classes, eq(classes.id, studentHistory.classId))
        .groupBy(studentHistory.batchId, classes.name, sections.name).orderBy(desc(first));
    }));

  app.post('/students/promotions/:id/undo', { preHandler: write, schema: { tags, summary: 'Put one promotion back as it was', params: id } },
    async (req) => {
      const schoolId = schoolOf(req);
      return withTenant(req, async (tx) => {
        const q = orm(tx);
        const rows = await q.select().from(studentHistory).where(eq(studentHistory.batchId, req.params.id));
        if (!rows.length) throw notFound('Promotion');
        for (const r of rows) {
          // Only someone who had passed out gets their status back; others keep what they have now.
          await q.update(students).set({ classId: r.classId, sectionId: r.sectionId, rollNo: r.rollNo, status: r.result === 'passed_out' ? 'active' : undefined })
            .where(eq(students.id, r.studentId));
        }
        await q.delete(studentHistory).where(eq(studentHistory.batchId, req.params.id));
        await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'students.promotion_undone', entity: 'section', entityId: rows[0]!.sectionId, meta: { count: rows.length } });
        return { restored: rows.length };
      });
    });

  // ── Certificates ──────────────────────────────────────────────────────────
  app.get('/students/:id/certificates', { preHandler: write, schema: { tags, summary: 'Certificates issued to a student', params: id } },
    async (req) => withTenant(req, (tx) => orm(tx).select({ id: certificates.id, kind: certificates.kind, number: certificates.number, issuedOn: certificates.issuedOn })
      .from(certificates).where(eq(certificates.studentId, req.params.id)).orderBy(desc(certificates.createdAt))));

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
      const q = orm(tx);
      const parent = (where?: SQL) => sql<string | null>`${q.select({ name: users.name }).from(guardians).innerJoin(users, eq(users.id, guardians.userId))
        .where(and(eq(guardians.studentId, students.id), where)).orderBy(desc(guardians.isPrimary)).limit(1)}`;
      const unpaid = q.select({ total: sql`sum(${invoices.subtotalPaise} + ${invoices.lateFeePaise} - ${invoices.discountPaise} - ${invoices.paidPaise})` })
        .from(invoices).where(and(eq(invoices.studentId, students.id), inArray(invoices.status, ['due', 'partial', 'overdue'])));
      const [st] = await q.select({
        ...getTableColumns(students), className: classes.name, sectionName: sql<string>`${sections.name}`,
        father: parent(eq(guardians.relation, 'Father')), mother: parent(eq(guardians.relation, 'Mother')), guardian: parent(),
        duePaise: sql<number>`coalesce(${unpaid}, 0)::bigint`,
      }).from(students)
        .innerJoin(classes, eq(classes.id, students.classId))
        .innerJoin(sections, eq(sections.id, students.sectionId))
        .where(eq(students.id, req.params.id))
        .for('update', { of: students });
      if (!st) throw notFound('Student');
      if (b.kind === 'transfer') {
        const [had] = await q.select({ id: certificates.id }).from(certificates).where(and(eq(certificates.studentId, st.id), eq(certificates.kind, 'transfer')));
        if (had) throw conflict('A transfer certificate has already been issued. Print the same one again.');
        if (st.duePaise > 0 && !b.allowDues) throw conflict(`Fees of ₹${(st.duePaise / 100).toLocaleString('en-IN')} are unpaid. Collect them, or confirm that the certificate is to be issued anyway.`);
      }
      const day = await today(tx, schoolId);
      const [title, prefix] = TITLES[b.kind];
      const [next] = await report<{ n: number }>(tx, sql`select next_number(${schoolId}, ${`certificate:${b.kind}:${day.slice(0, 4)}`}) as n`);
      const n = next!.n;
      const number = `${prefix}-${day.slice(0, 4)}-${String(n).padStart(4, '0')}`;
      const data: CertificateData = {
        title, name: `${st.firstName} ${st.lastName}`.trim(), admissionNo: st.admissionNo, gender: st.gender, dob: st.dob,
        father: st.father ?? st.guardian ?? '', mother: st.mother ?? '', className: `${st.className} - ${st.sectionName}`,
        admittedOn: st.admittedOn, category: st.category ?? '', apaarId: st.apaarId ?? '', pen: st.pen ?? '',
        leavingDate: b.kind === 'transfer' ? b.leavingDate ?? day : '', reason: b.reason, conduct: b.conduct, purpose: b.purpose,
        duesNote: b.kind === 'transfer' ? (st.duePaise > 0 ? 'Fees outstanding' : 'No dues') : '',
      };
      const [c] = await q.insert(certificates)
        .values({ schoolId, studentId: st.id, kind: b.kind, number, issuedOn: day, data, issuedBy: authOf(req).userId })
        .returning({ id: certificates.id });
      if (b.kind === 'transfer') await q.update(students).set({ status: 'inactive' }).where(eq(students.id, st.id));
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'certificate.issued', entity: 'student', entityId: st.id, meta: { kind: b.kind, number, duesPaise: st.duePaise } });
      return { id: c!.id, number };
    });
    return reply.status(201).send(row);
  });

  app.get('/certificates/:id.pdf', { preHandler: write, schema: { tags, summary: 'Print a certificate', params: id } }, async (req, reply) => {
    const found = await withTenant(req, async (tx) => {
      const [c] = await orm(tx).select({ number: certificates.number, issuedOn: certificates.issuedOn, data: certificates.data })
        .from(certificates).where(eq(certificates.id, req.params.id));
      if (!c) throw notFound('Certificate');
      return { ...c, school: await schoolHead(tx, schoolOf(req)) };
    });
    await withLogo(req.server.deps.db, req.server.deps.config, found.school);
    return sendPdf(reply, found.number, await certificatePdf(found.school, found.number, found.issuedOn, found.data));
  });

  // ── Identity cards ────────────────────────────────────────────────────────
  app.get('/students/id-cards.pdf', { preHandler: write, schema: { tags, summary: 'Identity cards of a section, eight to a page', querystring: z.object({ sectionId: z.string().uuid() }) } }, async (req, reply) => {
    const found = await withTenant(req, async (tx) => {
      const q = orm(tx);
      const first = q.select({ guardian: sql<string | null>`${users.name}`.as('guardian_name'), phone: sql<string | null>`${users.phone}`.as('guardian_phone') })
        .from(guardians).innerJoin(users, eq(users.id, guardians.userId))
        .where(eq(guardians.studentId, students.id)).orderBy(desc(guardians.isPrimary)).limit(1).as('pg');
      const pupils = await q.select({
        ...cardColumns, dob: students.dob, bloodGroup: students.bloodGroup, address: students.address, guardian: first.guardian, phone: first.phone,
      }).from(students)
        .innerJoin(classes, eq(classes.id, students.classId))
        .innerJoin(sections, eq(sections.id, students.sectionId))
        .leftJoinLateral(first, sql`true`)
        .where(inSection(req.query.sectionId)).orderBy(...byRoll);
      if (!pupils.length) throw badRequest('This section has no students.');
      const [year] = await q.select({ name: academicYears.name }).from(academicYears).where(eq(academicYears.isCurrent, true));
      return { students: pupils, year: year?.name ?? '', school: await schoolHead(tx, schoolOf(req)) };
    });
    await withLogo(req.server.deps.db, req.server.deps.config, found.school);
    return sendPdf(reply, 'id-cards', await idCardsPdf(found.school, found.year, found.students));
  });

  app.get('/exams/:id/admit-cards.pdf', { preHandler: requirePerm('exams.manage'), schema: { tags: ['Exams'], summary: 'Admit cards of a section', params: id, querystring: z.object({ sectionId: z.string().uuid() }) } }, async (req, reply) => {
    const found = await withTenant(req, async (tx) => {
      const q = orm(tx);
      const [exam] = await q.select({ name: exams.name }).from(exams).where(eq(exams.id, req.params.id));
      if (!exam) throw notFound('Exam');
      const subjects = await q.select({ subject: examPapers.subject }).from(examPapers)
        .innerJoin(sections, eq(sections.classId, examPapers.classId))
        .where(and(eq(examPapers.examId, req.params.id), eq(sections.id, req.query.sectionId))).orderBy(asc(examPapers.subject));
      if (!subjects.length) throw badRequest('Add the subjects of this class to the exam first.');
      const pupils = await q.select(cardColumns).from(students)
        .innerJoin(classes, eq(classes.id, students.classId))
        .innerJoin(sections, eq(sections.id, students.sectionId))
        .where(inSection(req.query.sectionId)).orderBy(...byRoll);
      if (!pupils.length) throw badRequest('This section has no students.');
      return { exam: exam.name, subjects: subjects.map((s) => s.subject), students: pupils, school: await schoolHead(tx, schoolOf(req)) };
    });
    await withLogo(req.server.deps.db, req.server.deps.config, found.school);
    return sendPdf(reply, 'admit-cards', await admitCardsPdf(found.school, found.exam, found.subjects, found.students));
  });
};

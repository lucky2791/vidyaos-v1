import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { notFound } from '../../core/errors.js';
import { audit, boolQuery, isoDate, offsetOf, pageQuery, parseCsv, todayIn, toCsv } from '../../core/util.js';
import {
  SORTS, createStudent, getStudent, linkGuardian, studentRows, studentWhere, updateStudent,
} from './students.service.js';
import { forViewer, teachesOnly, visibleSections } from './students.access.js';
import { and, asc, count, eq } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { classes, guardians, sections, students } from '../../db/schema.js';

const guardian = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().min(10).max(16),
  email: z.string().email().optional().or(z.literal('').transform(() => undefined)),
  relation: z.enum(['Father', 'Mother', 'Guardian', 'Parent']).default('Parent'),
  isPrimary: z.boolean().optional(),
});

const studentBody = z.object({
  admissionNo: z.string().trim().min(1).max(30),
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().max(60).optional().default(''),
  gender: z.enum(['M', 'F', 'O']),
  // The latest possible "today" anywhere in India.
  dob: isoDate.refine((d) => d <= todayIn('Asia/Kolkata'), 'Date of birth cannot be in the future').nullable().optional(),
  sectionId: z.string().uuid(),
  rollNo: z.number().int().min(1).max(999).nullable().optional(),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  admittedOn: isoDate.optional(),
  category: z.enum(['General', 'OBC', 'SC', 'ST', 'EWS']).nullable().optional(),
  apaarId: z.string().trim().max(20).nullable().optional(),
  pen: z.string().trim().max(20).nullable().optional(),
  previousSchool: z.string().trim().max(120).nullable().optional(),
});

const filters = z.object({
  q: z.string().max(80).optional(),
  classId: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  status: z.enum(['active', 'inactive', 'alumni']).optional(),
  gender: z.enum(['M', 'F', 'O']).optional(),
  hasDues: boolQuery.optional(),
});

const EXPORT_COLUMNS = [
  { key: 'admissionNo', label: 'admission_no' }, { key: 'firstName', label: 'first_name' }, { key: 'lastName', label: 'last_name' },
  { key: 'gender', label: 'gender' }, { key: 'dob', label: 'dob' }, { key: 'className', label: 'class' },
  { key: 'sectionName', label: 'section' }, { key: 'rollNo', label: 'roll_no' }, { key: 'status', label: 'status' },
  { key: 'guardianName', label: 'guardian_name' }, { key: 'guardianPhone', label: 'guardian_phone' },
  { key: 'guardianRelation', label: 'guardian_relation' }, { key: 'address', label: 'address' }, { key: 'dueRupees', label: 'fee_due_inr' },
  { key: 'category', label: 'category' }, { key: 'apaarId', label: 'apaar_id' }, { key: 'pen', label: 'pen' },
];
const IMPORT_HEADER = 'admission_no,first_name,last_name,gender,dob,class,section,roll_no,guardian_name,guardian_phone,guardian_relation,address';

export const studentsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Students'];
  const id = z.object({ id: z.string().uuid() });

  app.get('/students', {
    preHandler: requirePerm('students.read'),
    schema: {
      tags, summary: 'Search and filter students (paged)',
      querystring: pageQuery.merge(filters).extend({ sort: z.enum(Object.keys(SORTS) as [keyof typeof SORTS]).default('class') }),
    },
  }, async (req) => withTenant(req, async (tx) => {
    const q = req.query;
    const a = authOf(req);
    // A phone number can only be searched for by someone who may see it, and dues only filtered with the fees permission.
    const asked = studentWhere(tx, { ...q, hasDues: a.permissions.has('fees.read') ? q.hasDues : undefined, phoneSearch: !teachesOnly(a) });
    const where = and(asked, visibleSections(tx, a));
    const [found] = await orm(tx).select({ total: count() }).from(students).innerJoin(sections, eq(sections.id, students.sectionId)).where(where);
    const items = await studentRows(tx).where(where).orderBy(...SORTS[q.sort], asc(students.id)).limit(q.pageSize).offset(offsetOf(q));
    return { items: items.map((i) => forViewer(a, i)), total: found!.total, page: q.page, pageSize: q.pageSize };
  }));

  app.get('/students/export.csv', {
    preHandler: requirePerm('students.export'),
    schema: { tags, summary: 'Export filtered students as CSV', querystring: filters },
  }, async (req, reply) => {
    const rows = await withTenant(req, async (tx) => {
      const a = authOf(req);
      const r = (await studentRows(tx).where(and(studentWhere(tx, req.query), visibleSections(tx, a)))
        .orderBy(asc(classes.grade), asc(sections.name), asc(students.rollNo))).map((x) => forViewer(a, x));
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'students.exported', entity: 'student', meta: { count: r.length } });
      return r;
    });
    const csv = toCsv(rows.map((r) => ({ ...r, dueRupees: r.duePaise === undefined ? '' : r.duePaise / 100 })), EXPORT_COLUMNS);
    return reply.header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="students-${new Date().toISOString().slice(0, 10)}.csv"`).send(csv);
  });

  app.get('/students/import/template.csv', { preHandler: requirePerm('students.write'), schema: { tags, summary: 'CSV template for bulk import' } }, async (_req, reply) =>
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="students-import-template.csv"')
      .send(`${IMPORT_HEADER}\r\nADM-1001,Aarav,Sharma,M,2015-04-12,Class 5,A,1,Rakesh Sharma,9876543210,Father,"12 MG Road, Varanasi"\r\n`));

  app.post('/students/import', {
    preHandler: requirePerm('students.write'),
    schema: {
      tags, summary: 'Bulk import students from CSV. Validates every row; imports only when there are no errors (unless dryRun).',
      body: z.object({ csv: z.string().min(10).max(4_000_000), dryRun: z.boolean().default(false) }),
    },
  }, async (req) => {
    const schoolId = schoolOf(req);
    const rows = parseCsv(req.body.csv);
    return withTenant(req, async (tx) => {
      const q = orm(tx);
      const known = await q.select({ id: sections.id, className: classes.name, name: sections.name }).from(sections).innerJoin(classes, eq(classes.id, sections.classId));
      const sectionKey = (c: string, s: string) => `${c.trim().toLowerCase()}|${s.trim().toUpperCase()}`;
      const sectionMap = new Map(known.map((s) => [sectionKey(s.className, s.name), s.id]));
      const existing = new Set((await q.select({ admissionNo: students.admissionNo }).from(students)).map((r) => r.admissionNo));
      const seen = new Set<string>();
      const errors: { row: number; message: string }[] = [];
      const valid: { input: any; guardian: any }[] = [];

      rows.forEach((r, i) => {
        const rowNo = i + 2; // header is row 1
        const sectionId = sectionMap.get(sectionKey(r.class ?? '', r.section ?? ''));
        const problems: string[] = [];
        if (!r.admission_no) problems.push('admission_no is required');
        else if (existing.has(r.admission_no) || seen.has(r.admission_no)) problems.push(`admission_no ${r.admission_no} already exists`);
        if (!r.first_name) problems.push('first_name is required');
        if (!['M', 'F', 'O'].includes((r.gender ?? '').toUpperCase())) problems.push('gender must be M, F or O');
        if (r.dob && !isoDate.safeParse(r.dob).success) problems.push('dob must be a real date, YYYY-MM-DD');
        else if (r.dob && r.dob > todayIn('Asia/Kolkata')) problems.push('dob cannot be in the future');
        if (!sectionId) problems.push(`class "${r.class}" / section "${r.section}" not found`);
        if (r.guardian_phone && r.guardian_phone.replace(/\D/g, '').length < 10) problems.push('guardian_phone must have 10 digits');
        if (problems.length) { errors.push({ row: rowNo, message: problems.join('; ') }); return; }
        seen.add(r.admission_no);
        valid.push({
          input: {
            admissionNo: r.admission_no, firstName: r.first_name, lastName: r.last_name ?? '', gender: r.gender.toUpperCase(),
            dob: r.dob || null, sectionId, rollNo: r.roll_no ? Number(r.roll_no) : null, address: r.address || null,
          },
          guardian: r.guardian_phone
            ? { name: r.guardian_name || 'Parent', phone: r.guardian_phone, relation: (['Father', 'Mother', 'Guardian'].includes(r.guardian_relation) ? r.guardian_relation : 'Parent'), isPrimary: true }
            : null,
        });
      });

      if (req.body.dryRun || errors.length) return { total: rows.length, valid: valid.length, created: 0, errors };
      for (const v of valid) await createStudent(tx, schoolId, v.input, v.guardian ? [v.guardian] : []);
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'students.imported', entity: 'student', meta: { count: valid.length } });
      return { total: rows.length, valid: valid.length, created: valid.length, errors };
    });
  });

  app.get('/students/:id', { preHandler: requirePerm('students.read'), schema: { tags, summary: 'Student profile with guardians, attendance and fees', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const [seen] = await orm(tx).select({ id: students.id }).from(students).innerJoin(sections, eq(sections.id, students.sectionId))
        .where(and(eq(students.id, req.params.id), visibleSections(tx, a)));
      if (!seen) throw notFound('Student');
      return forViewer(a, await getStudent(tx, req.params.id));
    }));

  app.post('/students', {
    preHandler: requirePerm('students.write'),
    schema: { tags, summary: 'Admit a student (guardians get a parent login by phone)', body: studentBody.extend({ guardians: z.array(guardian).max(4).default([]) }) },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const student = await withTenant(req, async (tx) => {
      const { guardians, ...input } = req.body;
      const sid = await createStudent(tx, schoolId, input, guardians);
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'student.created', entity: 'student', entityId: sid, meta: { admissionNo: input.admissionNo } });
      return forViewer(authOf(req), await getStudent(tx, sid));
    });
    return reply.status(201).send(student);
  });

  app.put('/students/:id', {
    preHandler: requirePerm('students.write'),
    schema: { tags, summary: 'Update a student', params: id, body: studentBody.extend({ status: z.enum(['active', 'inactive', 'alumni']) }) },
  }, async (req) => withTenant(req, async (tx) => {
    await updateStudent(tx, req.params.id, req.body);
    await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'student.updated', entity: 'student', entityId: req.params.id });
    return forViewer(authOf(req), await getStudent(tx, req.params.id));
  }));

  app.post('/students/:id/guardians', {
    preHandler: requirePerm('students.write'),
    schema: { tags, summary: 'Add or update a guardian', params: id, body: guardian },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const result = await withTenant(req, async (tx) => {
      const [st] = await orm(tx).select({ id: students.id }).from(students).where(eq(students.id, req.params.id));
      if (!st) throw notFound('Student');
      await linkGuardian(tx, schoolId, req.params.id, req.body);
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'guardian.linked', entity: 'student', entityId: req.params.id });
      return forViewer(authOf(req), await getStudent(tx, req.params.id));
    });
    return reply.status(201).send(result);
  });

  app.delete('/students/:id/guardians/:guardianId', {
    preHandler: requirePerm('students.write'),
    schema: { tags, summary: 'Unlink a guardian', params: z.object({ id: z.string().uuid(), guardianId: z.string().uuid() }) },
  }, async (req) => withTenant(req, async (tx) => {
    await orm(tx).delete(guardians).where(and(eq(guardians.id, req.params.guardianId), eq(guardians.studentId, req.params.id)));
    await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'guardian.unlinked', entity: 'student', entityId: req.params.id });
    return forViewer(authOf(req), await getStudent(tx, req.params.id));
  }));
};

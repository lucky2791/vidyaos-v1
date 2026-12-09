import { randomUUID } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { AppError, badRequest, forbidden, notFound } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { putObject, removeObject, storageOf } from '../../core/storage.js';
import { audit } from '../../core/util.js';
import { academicYears, cardDesigns, classes, examPapers, exams, personPhotos, roles, sections, students, users } from '../../db/schema.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { schoolHead, withLogo } from '../schools/branding.js';
import { sectionStudents, staffPeople, type Person } from './cards.data.js';
import { admitPdf, identityPdf, type CardPerson, type Paper } from './cards.pdf.js';
import { designsOf, SCHEMAS, type CardKind, type Designs } from './design.js';
import { photoBytes, photoRows, readPhoto, type PhotoRow } from './photos.js';

const id = z.object({ id: z.string().uuid() });
const sectionQuery = z.object({ sectionId: z.string().uuid() });
const personKind = z.enum(['student', 'staff']);
const who = z.object({ kind: personKind, id: z.string().uuid() });
const cardKind = z.object({ kind: z.enum(['student', 'staff', 'admit']) });
const body = z.record(z.string(), z.unknown());
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), 'This date does not exist.');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const sendPdf = (reply: FastifyReply, name: string, pdf: Buffer) =>
  reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `inline; filename="${name}.pdf"`).send(pdf);

/** Photos of students go with the right to edit students, photos of staff with the right to edit staff. */
function mayEdit(req: FastifyRequest, kind: 'student' | 'staff') {
  if (!authOf(req).permissions.has(kind === 'student' ? 'students.write' : 'users.write')) throw forbidden();
}

async function mustExist(tx: Tx, schoolId: string, kind: 'student' | 'staff', personId: string) {
  const q = orm(tx);
  const [found] = kind === 'student'
    ? await q.select({ id: students.id }).from(students).where(eq(students.id, personId))
    : await q.select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
      .where(and(eq(users.id, personId), eq(users.schoolId, schoolId), ne(roles.key, 'parent')));
  if (!found) throw notFound(kind === 'student' ? 'Student' : 'Staff member');
}

const currentYear = async (tx: Tx) =>
  (await orm(tx).select({ name: academicYears.name }).from(academicYears).where(eq(academicYears.isCurrent, true)))[0]?.name ?? '';

/** A design is checked against the shape of its kind; a wrong one is the caller's mistake. */
function readDesign<K extends CardKind>(kind: K, value: unknown): Designs[K] {
  const parsed = SCHEMAS[kind].safeParse(value);
  if (!parsed.success) throw badRequest(`Check the card design: ${parsed.error.issues[0]!.path.join('.')} is not valid.`);
  return parsed.data as Designs[K];
}

export const cardRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['Cards'];
  const design = requirePerm('settings.write');
  const { db, config } = app.deps;

  const withPhotos = async (people: Person[], rows: PhotoRow[]) => {
    const bytes = await photoBytes(db, config, rows);
    return people.map((p) => ({ ...p, photo: bytes.get(p.id) ?? null }));
  };

  // ── Designs ─────────────────────────────────────────────────────────────
  app.get('/cards/designs', { preHandler: requirePerm('settings.write', 'students.write', 'users.write', 'exams.manage'), schema: { tags, summary: 'How this school\'s cards look' } },
    async (req) => withTenant(req, (tx) => designsOf(tx, schoolOf(req))));

  app.put('/cards/designs/:kind', { preHandler: design, schema: { tags, summary: 'Save a card design', params: cardKind, body } }, async (req) => {
    const { kind } = req.params;
    const value = readDesign(kind, req.body);
    const schoolId = schoolOf(req);
    await withTenant(req, async (tx) => {
      await orm(tx).insert(cardDesigns).values({ schoolId, kind, design: value })
        .onConflictDoUpdate({ target: [cardDesigns.schoolId, cardDesigns.kind], set: { design: value, updatedAt: sql`now()` } });
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'cards.design_saved', entity: 'card_design', meta: { kind } });
    });
    return value;
  });

  app.post('/cards/preview/:kind', { preHandler: design, schema: { tags, summary: 'A sample card with a design that is not saved yet', params: cardKind, body } }, async (req, reply) => {
    const { kind } = req.params;
    const value = readDesign(kind, req.body);
    const { school, year } = await withTenant(req, async (tx) => ({ school: await schoolHead(tx, schoolOf(req)), year: await currentYear(tx) }));
    await withLogo(db, config, school);
    const pupil: CardPerson = { name: 'Aarav Sharma', code: 'ADM-0001', photo: null, facts: { class: 'V - A', rollNo: '12', admissionNo: 'ADM-0001', dob: '14 Aug 2015', blood: 'B+', parent: 'Rakesh Sharma', phone: '98XXXXXX10', address: '12, Station Road' } };
    const teacher: CardPerson = { name: 'Priya Verma', code: 'STAFF-0001', photo: null, facts: { designation: 'TGT Mathematics', role: 'Teacher', phone: '98XXXXXX20', email: 'priya@school.in' } };
    const papers = ['English', 'Hindi', 'Mathematics', 'Science'].map((subject, i) => ({ subject, date: `2027-03-0${i + 2}`, startTime: '09:00', endTime: '12:00' }));
    const pdf = kind === 'admit'
      ? await admitPdf(school, 'Sample Examination', value as Designs['admit'], papers, [pupil])
      : await identityPdf(school, kind === 'staff' ? 'STAFF IDENTITY CARD' : `IDENTITY CARD ${year}`, value as Designs['student'], [kind === 'staff' ? teacher : pupil]);
    return sendPdf(reply, 'sample', pdf);
  });

  // ── Printing ────────────────────────────────────────────────────────────
  app.get('/students/id-cards.pdf', { preHandler: requirePerm('students.write'), schema: { tags, summary: 'Identity cards of a section', querystring: sectionQuery } }, async (req, reply) => {
    const found = await withTenant(req, async (tx) => {
      const people = await sectionStudents(tx, req.query.sectionId);
      if (!people.length) throw badRequest('This section has no students.');
      const chosen = (await designsOf(tx, schoolOf(req))).student;
      return {
        people, chosen, year: await currentYear(tx), school: await schoolHead(tx, schoolOf(req)),
        photos: chosen.photo ? await photoRows(tx, 'student', people.map((p) => p.id)) : [],
      };
    });
    await withLogo(db, config, found.school);
    return sendPdf(reply, 'id-cards', await identityPdf(found.school, `IDENTITY CARD ${found.year}`, found.chosen, await withPhotos(found.people, found.photos)));
  });

  app.get('/cards/staff.pdf', { preHandler: requirePerm('users.write'), schema: { tags, summary: 'Identity cards of the staff' } }, async (req, reply) => {
    const found = await withTenant(req, async (tx) => {
      const people = await staffPeople(tx, schoolOf(req));
      if (!people.length) throw badRequest('Add your staff first.');
      const chosen = (await designsOf(tx, schoolOf(req))).staff;
      return { people, chosen, school: await schoolHead(tx, schoolOf(req)), photos: chosen.photo ? await photoRows(tx, 'staff', people.map((p) => p.id)) : [] };
    });
    await withLogo(db, config, found.school);
    return sendPdf(reply, 'staff-id-cards', await identityPdf(found.school, 'STAFF IDENTITY CARD', found.chosen, await withPhotos(found.people, found.photos)));
  });

  app.get('/exams/:id/admit-cards.pdf', { preHandler: requirePerm('exams.manage'), schema: { tags, summary: 'Admit cards of a section', params: id, querystring: sectionQuery } }, async (req, reply) => {
    const found = await withTenant(req, async (tx) => {
      const q = orm(tx);
      const [exam] = await q.select({ name: exams.name }).from(exams).where(eq(exams.id, req.params.id));
      if (!exam) throw notFound('Exam');
      const papers: Paper[] = await q.select({ subject: examPapers.subject, date: examPapers.examDate, startTime: examPapers.startTime, endTime: examPapers.endTime }).from(examPapers)
        .innerJoin(sections, eq(sections.classId, examPapers.classId))
        .where(and(eq(examPapers.examId, req.params.id), eq(sections.id, req.query.sectionId)))
        .orderBy(sql`${examPapers.examDate} nulls last`, asc(examPapers.startTime), asc(examPapers.subject));
      if (!papers.length) throw badRequest('Add the subjects of this class to the exam first.');
      const people = await sectionStudents(tx, req.query.sectionId);
      if (!people.length) throw badRequest('This section has no students.');
      const chosen = (await designsOf(tx, schoolOf(req))).admit;
      return { exam: exam.name, papers, people, chosen, school: await schoolHead(tx, schoolOf(req)), photos: chosen.photo ? await photoRows(tx, 'student', people.map((p) => p.id)) : [] };
    });
    await withLogo(db, config, found.school);
    return sendPdf(reply, 'admit-cards', await admitPdf(found.school, found.exam, found.chosen, found.papers, await withPhotos(found.people, found.photos)));
  });

  // ── Date sheet ──────────────────────────────────────────────────────────
  app.get('/exams/:id/datesheet', { preHandler: requirePerm('exams.manage'), schema: { tags, summary: 'When each paper of an exam is held', params: id } },
    async (req) => withTenant(req, (tx) => orm(tx).select({
      classId: examPapers.classId, className: classes.name, subject: examPapers.subject, date: examPapers.examDate, startTime: examPapers.startTime, endTime: examPapers.endTime,
    }).from(examPapers).innerJoin(classes, eq(classes.id, examPapers.classId))
      .where(eq(examPapers.examId, req.params.id)).orderBy(asc(classes.grade), asc(classes.name), asc(examPapers.subject))));

  app.put('/exams/:id/datesheet', {
    preHandler: requirePerm('exams.manage'),
    schema: {
      tags, summary: 'Set paper dates and times for one class, or for every class taking the same subject', params: id,
      body: z.object({
        classId: z.string().uuid(), allClasses: z.boolean().default(false),
        entries: z.array(z.object({ subject: z.string().min(1).max(40), date: date.nullable(), startTime: time.nullable(), endTime: time.nullable() })).min(1).max(40),
      }),
    },
  }, async (req) => {
    const { classId, allClasses, entries } = req.body;
    if (entries.some((e) => e.startTime && e.endTime && e.endTime <= e.startTime)) throw badRequest('A paper must end after it starts.');
    return withTenant(req, async (tx) => {
      const q = orm(tx);
      const [exam] = await q.select({ id: exams.id }).from(exams).where(eq(exams.id, req.params.id));
      if (!exam) throw notFound('Exam');
      for (const e of entries) {
        await q.update(examPapers).set({ examDate: e.date, startTime: e.startTime, endTime: e.endTime })
          .where(and(eq(examPapers.examId, exam.id), eq(examPapers.subject, e.subject), allClasses ? undefined : eq(examPapers.classId, classId)));
      }
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'exam.datesheet_saved', entity: 'exam', entityId: exam.id });
      return { ok: true };
    });
  });

  // ── Photographs ─────────────────────────────────────────────────────────
  app.get('/cards/people/:kind', { schema: { tags, summary: 'Who has a photo (students of a section, or the staff)', params: z.object({ kind: personKind }), querystring: z.object({ sectionId: z.string().uuid().optional() }) } },
    async (req) => {
      const { kind } = req.params;
      mayEdit(req, kind);
      if (kind === 'student' && !req.query.sectionId) throw badRequest('Choose a section.');
      return withTenant(req, async (tx) => {
        const people = kind === 'student' ? await sectionStudents(tx, req.query.sectionId!) : await staffPeople(tx, schoolOf(req));
        const has = new Set((await photoRows(tx, kind, people.map((p) => p.id))).map((r) => r.personId));
        return people.map((p) => ({
          id: p.id, name: p.name, hasPhoto: has.has(p.id), rollNo: p.facts.rollNo ?? null,
          sub: (kind === 'student' ? p.facts.admissionNo : p.facts.role) ?? '',
        }));
      });
    });

  app.get('/cards/photo/:kind/:id', { schema: { tags, summary: 'One photograph as a data URL, or null', params: who } }, async (req) => {
    const { kind } = req.params;
    mayEdit(req, kind);
    const rows = await withTenant(req, (tx) => photoRows(tx, kind, [req.params.id]));
    const data = (await photoBytes(db, config, rows)).get(req.params.id);
    return { photo: data ? `data:${rows[0]!.mime};base64,${data.toString('base64')}` : null };
  });

  app.put('/cards/photo/:kind/:id', { schema: { tags, summary: 'Set a photograph (PNG or JPEG, up to 150 KB)', params: who, body: z.object({ dataUrl: z.string().max(210_000) }) } }, async (req) => {
    const { kind } = req.params;
    mayEdit(req, kind);
    const schoolId = schoolOf(req);
    const picture = readPhoto(req.body.dataUrl);
    await withTenant(req, (tx) => mustExist(tx, schoolId, kind, req.params.id));
    const rc = await runtimeConfig(db, config);
    const storage = storageOf(rc);
    // The name cannot be guessed from the person.
    const key = storage === 'db' ? null : `photos/${schoolId}/${randomUUID()}.${picture.mime === 'image/png' ? 'png' : 'jpg'}`;
    if (storage !== 'db') {
      try {
        await putObject(rc, storage, key!, picture.data, picture.mime);
      } catch {
        throw new AppError(502, 'STORAGE_FAILED', 'The photo could not be saved in the chosen storage. Ask the platform administrator to check it.');
      }
    }
    const old = await withTenant(req, async (tx) => {
      const [before] = await photoRows(tx, kind, [req.params.id]);
      const q = orm(tx);
      await q.delete(personPhotos).where(eq(kind === 'student' ? personPhotos.studentId : personPhotos.userId, req.params.id));
      await q.insert(personPhotos).values({
        schoolId, studentId: kind === 'student' ? req.params.id : null, userId: kind === 'staff' ? req.params.id : null,
        mime: picture.mime, storage, objectKey: key, data: storage === 'db' ? picture.data : null,
      });
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'cards.photo_saved', entity: kind, entityId: req.params.id });
      return before;
    });
    if (old && old.storage !== 'db') await removeObject(rc, old.storage, old.objectKey!).catch(() => {});
    return { ok: true };
  });

  app.delete('/cards/photo/:kind/:id', { schema: { tags, summary: 'Remove a photograph', params: who } }, async (req) => {
    const { kind } = req.params;
    mayEdit(req, kind);
    const old = await withTenant(req, async (tx) => {
      const [before] = await photoRows(tx, kind, [req.params.id]);
      if (!before) throw notFound('Photo');
      await orm(tx).delete(personPhotos).where(eq(kind === 'student' ? personPhotos.studentId : personPhotos.userId, req.params.id));
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'cards.photo_removed', entity: kind, entityId: req.params.id });
      return before;
    });
    if (old.storage !== 'db') await removeObject(await runtimeConfig(db, config), old.storage, old.objectKey!).catch(() => {});
    return { ok: true };
  });
};

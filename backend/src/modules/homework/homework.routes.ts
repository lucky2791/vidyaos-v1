import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { AppError, badRequest, forbidden, notFound } from '../../core/errors.js';
import { putObject, removeObject, storageOf } from '../../core/storage.js';
import { randomUUID } from 'node:crypto';
import { MAX_FILES, dueNote, fileBytes, filesOf, readAttachment, sendFile } from './homework.files.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { audit, enqueue, isoDate, offsetOf, pageQuery, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, asc, desc, eq, exists, gte, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { classes, holidays, homework, homeworkFiles, sections, subjects, timetableEntries, users } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });

/** Condition over homework. `null` means every section. */
const inSections = (ids: string[] | null) => (ids === null ? undefined : inArray(homework.sectionId, ids));

/** Homework rows, newest first, with the list of each one's files. Also used by the parent app. */
export async function listHomework(tx: Tx, o: { sectionIds: string[] | null; limit: number; offset: number; where?: SQL }) {
  const rows = await orm(tx).select({
    id: homework.id, sectionId: homework.sectionId, subject: homework.subject, title: homework.title, details: homework.details,
    dueDate: homework.dueDate, createdAt: homework.createdAt, editedAt: homework.editedAt, createdBy: homework.createdBy,
    author: users.name, sectionLabel: sql<string>`${classes.name} || '-' || ${sections.name}`,
  }).from(homework)
    .innerJoin(sections, eq(sections.id, homework.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .leftJoin(users, eq(users.id, homework.createdBy))
    .where(and(inSections(o.sectionIds), o.where))
    .orderBy(desc(homework.createdAt), asc(homework.id)).limit(o.limit).offset(o.offset);
  const files = await filesOf(tx, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, files: files.get(r.id) ?? [] }));
}

/**
 * Sections the caller may give homework to. Timetable managers: all. Teachers:
 * sections where they are class teacher or have a period.
 */
function writableSections(tx: Tx, a: AuthContext) {
  const q = orm(tx);
  const mine = a.permissions.has('timetable.manage')
    ? undefined
    : or(eq(sections.classTeacherId, a.userId), exists(q.select({ one: sql`1` }).from(timetableEntries)
        .where(and(eq(timetableEntries.sectionId, sections.id), eq(timetableEntries.teacherId, a.userId)))));
  return q.select({ id: sections.id, label: sql<string>`${classes.name} || '-' || ${sections.name}` })
    .from(sections).innerJoin(classes, eq(classes.id, sections.classId))
    .where(mine).orderBy(asc(classes.grade), asc(classes.name), asc(sections.name));
}

/** Only the teacher who gave the homework, or a timetable manager, may change it. */
async function mustOwn(tx: Tx, a: AuthContext, homeworkId: string) {
  const [h] = await orm(tx).select({ id: homework.id, createdBy: homework.createdBy, sectionId: homework.sectionId, dueDate: homework.dueDate }).from(homework).where(eq(homework.id, homeworkId));
  if (!h) throw notFound('Homework');
  if (h.createdBy !== a.userId && !a.permissions.has('timetable.manage')) throw forbidden('Only the teacher who gave this homework can change it.');
  return h;
}

export const homeworkRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  // Parents use /parent/children/:id/homework, which checks the guardian link.
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Homework'];
  const write = requirePerm('homework.write');
  const { db, config } = app.deps;

  app.get('/homework/sections', { preHandler: write, schema: { tags, summary: 'Sections I can give homework to' } },
    async (req) => withTenant(req, async (tx) => writableSections(tx, authOf(req))));

  app.get('/homework', {
    preHandler: requirePerm('academics.read'),
    schema: { tags, summary: 'Homework, newest first', querystring: pageQuery.extend({ sectionId: z.string().uuid().optional(), subject: z.string().trim().max(40).optional(), from: isoDate.optional(), to: isoDate.optional(), mine: z.enum(['true', 'false']).optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const q = req.query;
    // Without a section filter, a teacher sees their own sections; managers and office staff see all.
    const own = a.permissions.has('homework.write') && !a.permissions.has('timetable.manage');
    const sectionIds = q.sectionId ? [q.sectionId] : own ? (await writableSections(tx, a)).map((s) => s.id) : null;
    const where = and(
      q.subject ? sql`lower(${homework.subject}) = lower(${q.subject})` : undefined,
      q.from ? gte(homework.dueDate, q.from) : undefined,
      q.to ? lte(homework.dueDate, q.to) : undefined,
      q.mine === 'true' ? eq(homework.createdBy, a.userId) : undefined,
    );
    const total = await orm(tx).$count(homework, and(inSections(sectionIds), where));
    const items = await listHomework(tx, { sectionIds, limit: q.pageSize, offset: offsetOf(q), where });
    return { items, total, page: q.page, pageSize: q.pageSize };
  }));

  app.post('/homework', {
    preHandler: write,
    schema: {
      tags, summary: 'Give homework (notifies parents of the section)',
      body: z.object({
        sectionId: z.string().uuid(),
        subject: z.string().trim().min(1).max(40),
        title: z.string().trim().min(3).max(140),
        details: z.string().max(4000).default(''),
        dueDate: isoDate,
      }),
    },
  }, async (req, reply) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      if (!(await writableSections(tx, a)).some((s) => s.id === b.sectionId)) throw forbidden('You can give homework only to your own sections.');
      const s = await getSettings(tx, schoolId, ['school.timezone']);
      if (b.dueDate < todayIn(s['school.timezone'])) throw badRequest('The due date cannot be in the past.');
      const [created] = await orm(tx).insert(homework)
        .values({ schoolId, sectionId: b.sectionId, subject: b.subject, title: b.title, details: b.details, dueDate: b.dueDate, createdBy: a.userId })
        .returning();
      const h = created!;
      await enqueue(tx, schoolId, 'homework.published', { homeworkId: h.id });
      await audit(tx, req, { schoolId, userId: a.userId, action: 'homework.published', entity: 'homework', entityId: h.id, meta: { subject: b.subject } });
      return h;
    });
    const note = await withTenant(req, async (tx) => dueNote(b.dueDate, await orm(tx).select({ date: holidays.date, name: holidays.name }).from(holidays).where(eq(holidays.date, b.dueDate))));
    return reply.status(201).send({ ...row, files: [], note });
  });

  app.get('/homework/subjects', { preHandler: write, schema: { tags, summary: 'The school\'s subject list' } },
    async (req) => withTenant(req, async (tx) => (await orm(tx).select({ name: subjects.name }).from(subjects).orderBy(asc(subjects.name))).map((x) => x.name)));

  app.put('/homework/:id', {
    preHandler: write,
    schema: {
      tags, summary: 'Change homework (notifies parents of the section)', params: id,
      body: z.object({ subject: z.string().trim().min(1).max(40), title: z.string().trim().min(3).max(140), details: z.string().max(4000).default(''), dueDate: isoDate }),
    },
  }, async (req) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    return withTenant(req, async (tx) => {
      const before = await mustOwn(tx, a, req.params.id);
      const s = await getSettings(tx, schoolId, ['school.timezone']);
      if (b.dueDate !== before.dueDate && b.dueDate < todayIn(s['school.timezone'])) throw badRequest('The due date cannot be in the past.');
      const [updated] = await orm(tx).update(homework).set({ subject: b.subject, title: b.title, details: b.details, dueDate: b.dueDate, editedAt: sql`now()` })
        .where(eq(homework.id, req.params.id)).returning();
      await enqueue(tx, schoolId, 'homework.updated', { homeworkId: req.params.id });
      await audit(tx, req, { schoolId, userId: a.userId, action: 'homework.changed', entity: 'homework', entityId: req.params.id, meta: { subject: b.subject } });
      const files = await filesOf(tx, [req.params.id]);
      const day = await orm(tx).select({ date: holidays.date, name: holidays.name }).from(holidays).where(eq(holidays.date, b.dueDate));
      return { ...updated!, files: files.get(req.params.id) ?? [], note: dueNote(b.dueDate, day) };
    });
  });

  // ── Files: up to three pictures or PDFs of at most 2 MB each ───────────────
  app.post('/homework/:id/files', {
    preHandler: write,
    schema: { tags, summary: 'Attach a picture (PNG, JPEG) or a PDF, up to 2 MB', params: id, body: z.object({ name: z.string().trim().min(1).max(120), dataUrl: z.string().max(3_000_000) }) },
  }, async (req, reply) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const file = readAttachment(req.body.name, req.body.dataUrl);
    await withTenant(req, async (tx) => {
      await mustOwn(tx, a, req.params.id);
      const have = await orm(tx).$count(homeworkFiles, eq(homeworkFiles.homeworkId, req.params.id));
      if (have >= MAX_FILES) throw badRequest(`A homework can have at most ${MAX_FILES} files.`);
    });
    const rc = await runtimeConfig(db, config);
    // The host the school chose for pictures. Cloudinary takes pictures only, so a PDF stays in the database.
    const chosen = storageOf(rc);
    const storage = chosen === 'cloudinary' && file.mime === 'application/pdf' ? 'db' : chosen;
    const key = storage === 'db' ? null : `homework/${schoolId}/${randomUUID()}.${file.ext}`;
    if (storage !== 'db') {
      try { await putObject(rc, storage, key!, file.data, file.mime); }
      catch { throw new AppError(502, 'STORAGE_FAILED', 'The file could not be saved in the chosen storage. Ask the platform administrator to check it.'); }
    }
    try {
      const made = await withTenant(req, async (tx) => {
        const [row] = await orm(tx).insert(homeworkFiles).values({
          schoolId, homeworkId: req.params.id, name: file.name, mime: file.mime, sizeBytes: file.data.length, storage, objectKey: key, data: storage === 'db' ? file.data : null,
        }).returning({ id: homeworkFiles.id, name: homeworkFiles.name, mime: homeworkFiles.mime, size: homeworkFiles.sizeBytes });
        await audit(tx, req, { schoolId, userId: a.userId, action: 'homework.file_added', entity: 'homework', entityId: req.params.id, meta: { name: file.name } });
        return row!;
      });
      return reply.status(201).send(made);
    } catch (e) {
      if (storage !== 'db') await removeObject(rc, storage, key!).catch(() => {});
      throw e;
    }
  });

  app.get('/homework/files/:id', { preHandler: requirePerm('academics.read'), schema: { tags, summary: 'The file itself', params: id } }, async (req, reply) => {
    const row = await withTenant(req, async (tx) => (await orm(tx).select().from(homeworkFiles).where(eq(homeworkFiles.id, req.params.id)))[0]);
    if (!row) throw notFound('File');
    return sendFile(reply, row, await fileBytes(db, config, row));
  });

  app.delete('/homework/:id/files/:fileId', { preHandler: write, schema: { tags, summary: 'Remove one file', params: z.object({ id: z.string().uuid(), fileId: z.string().uuid() }) } }, async (req) => {
    const a = authOf(req);
    const gone = await withTenant(req, async (tx) => {
      await mustOwn(tx, a, req.params.id);
      const [f] = await orm(tx).delete(homeworkFiles).where(and(eq(homeworkFiles.id, req.params.fileId), eq(homeworkFiles.homeworkId, req.params.id))).returning();
      if (!f) throw notFound('File');
      await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: 'homework.file_removed', entity: 'homework', entityId: req.params.id, meta: { name: f.name } });
      return f;
    });
    if (gone.storage !== 'db') await removeObject(await runtimeConfig(db, config), gone.storage as 'disk', gone.objectKey!).catch(() => {});
    return { ok: true };
  });

  app.delete('/homework/:id', { preHandler: write, schema: { tags, summary: 'Remove homework and its files (author or timetable manager)', params: id } },
    async (req) => {
      const a = authOf(req);
      const kept = await withTenant(req, async (tx) => {
        const h = await mustOwn(tx, a, req.params.id);
        const q = orm(tx);
        const [info] = await q.select({ title: homework.title }).from(homework).where(eq(homework.id, h.id));
        const stored = await q.select({ storage: homeworkFiles.storage, key: homeworkFiles.objectKey }).from(homeworkFiles).where(eq(homeworkFiles.homeworkId, h.id));
        await q.delete(homework).where(eq(homework.id, h.id));
        await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: 'homework.removed', entity: 'homework', entityId: h.id, meta: { title: info?.title } });
        return stored;
      });
      const outside = kept.filter((f) => f.storage !== 'db');
      if (outside.length) {
        const rc = await runtimeConfig(db, config);
        await Promise.all(outside.map((f) => removeObject(rc, f.storage as 'disk', f.key!).catch(() => {})));
      }
      return { ok: true };
    });
};

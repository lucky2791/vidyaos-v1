import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { forbidden, notFound } from '../../core/errors.js';
import { enqueue } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, asc, count, desc, eq, gt, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { classes, guardians, messageReads, messages, sections, students, timetableEntries, users } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });
export const messageBody = z.object({ body: z.string().trim().min(1).max(2000) });
const fullName = sql<string>`trim(${students.firstName} || ' ' || ${students.lastName})`;
const sectionLabel = sql<string>`${classes.name} || '-' || ${sections.name}`;

/**
 * Condition over sections: principals and admins see every thread; a class teacher
 * only their own students (and subject teachers too, if the school chose that).
 */
async function scopeOf(tx: Tx, a: AuthContext) {
  if (a.permissions.has('attendance.mark_any')) return { where: undefined };
  const s = await getSettings(tx, a.schoolId!, ['messages.subject_teachers']);
  const classTeacher = eq(sections.classTeacherId, a.userId);
  return { where: s['messages.subject_teachers']
    ? or(classTeacher, inArray(sections.id, orm(tx).select({ id: timetableEntries.sectionId }).from(timetableEntries).where(eq(timetableEntries.teacherId, a.userId))))
    : classTeacher };
}

/** The latest 200 messages, oldest first, and marks the thread read. The caller must already have checked access. */
export async function readThread(tx: Tx, a: AuthContext, schoolId: string, studentId: string) {
  const q = orm(tx);
  const latest = q.select({
    id: messages.id, body: messages.body, fromParent: messages.fromParent, senderId: messages.senderId, createdAt: messages.createdAt,
    senderName: sql<string | null>`${users.name}`.as('sender_name'),
  }).from(messages).leftJoin(users, eq(users.id, messages.senderId))
    .where(eq(messages.studentId, studentId)).orderBy(desc(messages.createdAt)).limit(200).as('latest');
  const items = await q.select().from(latest).orderBy(asc(latest.createdAt));
  await q.insert(messageReads).values({ studentId, userId: a.userId, schoolId })
    .onConflictDoUpdate({ target: [messageReads.studentId, messageReads.userId], set: { lastReadAt: sql`clock_timestamp()` } });
  return items;
}

/** Saves a message and notifies the other side. The caller must already have checked access. */
export async function postMessage(tx: Tx, a: AuthContext, schoolId: string, studentId: string, body: string) {
  const q = orm(tx);
  const [msg] = await q.insert(messages).values({ schoolId, studentId, senderId: a.userId, fromParent: a.isParent, body })
    .returning({ id: messages.id, body: messages.body, fromParent: messages.fromParent, senderId: messages.senderId, createdAt: messages.createdAt });
  const [st] = await q.select({ firstName: students.firstName, teacherId: sections.classTeacherId }).from(students)
    .innerJoin(sections, eq(sections.id, students.sectionId)).where(eq(students.id, studentId));
  const to = a.isParent
    ? (st!.teacherId ? [st!.teacherId] : [])
    : (await q.select({ userId: guardians.userId }).from(guardians).where(eq(guardians.studentId, studentId))).map((g) => g.userId);
  if (to.length) {
    await enqueue(tx, schoolId, 'notify', {
      userIds: to, kind: 'message', title: a.isParent ? `Message about ${st!.firstName}` : `${a.name} sent a message`,
      body: body.slice(0, 140), link: a.isParent ? `/messages/${studentId}` : `/messages?child=${studentId}`,
    });
  }
  return msg;
}

export const messagesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  // Parents use /parent/children/:id/messages, which checks the guardian link.
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Messages'];
  const use = requirePerm('messages.use');

  async function studentInScope(tx: Tx, a: AuthContext, studentId: string) {
    const scope = await scopeOf(tx, a);
    const [st] = await orm(tx).select({ id: students.id, name: fullName, sectionLabel }).from(students)
      .innerJoin(sections, eq(sections.id, students.sectionId)).innerJoin(classes, eq(classes.id, sections.classId))
      .where(and(eq(students.id, studentId), scope.where));
    if (!st) throw notFound('Student');
    return st;
  }

  app.get('/messages/threads', {
    preHandler: use,
    schema: { tags, summary: 'Conversations I can see; with q, search students to start one', querystring: z.object({ q: z.string().trim().max(60).optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const q = req.query.q;
    const scope = await scopeOf(tx, a);
    const db = orm(tx);
    const last = db.select({ body: messages.body, createdAt: messages.createdAt }).from(messages)
      .where(eq(messages.studentId, students.id)).orderBy(desc(messages.createdAt)).limit(1).as('last');
    const readUpTo = db.select({ at: messageReads.lastReadAt }).from(messageReads)
      .where(and(eq(messageReads.studentId, students.id), eq(messageReads.userId, a.userId)));
    const unread = db.select({ n: count() }).from(messages)
      .where(and(eq(messages.studentId, students.id), eq(messages.fromParent, true), gt(messages.createdAt, sql`coalesce(${readUpTo}, '-infinity')`)));
    return db.select({
      studentId: students.id, name: fullName, sectionLabel, lastBody: last.body, lastAt: last.createdAt,
      unread: sql<number>`${unread}`.mapWith(Number),
    }).from(students)
      .innerJoin(sections, eq(sections.id, students.sectionId))
      .innerJoin(classes, eq(classes.id, sections.classId))
      .leftJoinLateral(last, sql`true`)
      .where(and(scope.where, eq(students.status, 'active'),
        q ? sql`(${students.firstName} || ' ' || ${students.lastName}) ilike ${'%' + q + '%'}` : isNotNull(last.createdAt)))
      .orderBy(sql`${last.createdAt} desc nulls last`, asc(students.firstName)).limit(50);
  }));

  app.get('/messages/students/:id', { preHandler: use, schema: { tags, summary: 'One conversation (marks it read)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const student = await studentInScope(tx, a, req.params.id);
      return { student, items: await readThread(tx, a, schoolOf(req), student.id) };
    }));

  app.post('/messages/students/:id', { preHandler: use, config: { rateLimit: { max: 20, timeWindow: '1 minute' } }, schema: { tags, summary: 'Write to the parents of a student', params: id, body: messageBody } },
    async (req, reply) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        await studentInScope(tx, a, req.params.id);
        return postMessage(tx, a, schoolId, req.params.id, req.body.body);
      });
      return reply.status(201).send(row);
    });
};

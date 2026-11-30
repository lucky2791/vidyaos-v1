import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant, type AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { forbidden, notFound } from '../../core/errors.js';
import { enqueue } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';

const id = z.object({ id: z.string().uuid() });
export const messageBody = z.object({ body: z.string().trim().min(1).max(2000) });

/** Principals and admins see every thread; a class teacher only their own students. */
async function scopeOf(tx: Tx, a: AuthContext) {
  if (a.permissions.has('attendance.mark_any')) return { where: tx`true` };
  const s = await getSettings(tx, a.schoolId!, ['messages.subject_teachers']);
  return { where: s['messages.subject_teachers']
    ? tx`(se.class_teacher_id = ${a.userId} or se.id in (select section_id from timetable_entries where teacher_id = ${a.userId}))`
    : tx`se.class_teacher_id = ${a.userId}` };
}

/** The latest 200 messages, oldest first, and marks the thread read. The caller must already have checked access. */
export async function readThread(tx: Tx, a: AuthContext, schoolId: string, studentId: string) {
  const items = await tx`
    select * from (
      select m.id, m.body, m.from_parent, m.sender_id, m.created_at, u.name as sender_name
      from messages m left join users u on u.id = m.sender_id
      where m.student_id = ${studentId} order by m.created_at desc limit 200
    ) latest order by created_at`;
  await tx`insert into message_reads (student_id, user_id, school_id) values (${studentId}, ${a.userId}, ${schoolId})
    on conflict (student_id, user_id) do update set last_read_at = clock_timestamp()`;
  return items;
}

/** Saves a message and notifies the other side. The caller must already have checked access. */
export async function postMessage(tx: Tx, a: AuthContext, schoolId: string, studentId: string, body: string) {
  const [msg] = await tx`
    insert into messages (school_id, student_id, sender_id, from_parent, body)
    values (${schoolId}, ${studentId}, ${a.userId}, ${a.isParent}, ${body})
    returning id, body, from_parent, sender_id, created_at`;
  const [st] = await tx<{ firstName: string; teacherId: string | null }[]>`
    select st.first_name, se.class_teacher_id as teacher_id from students st join sections se on se.id = st.section_id where st.id = ${studentId}`;
  const to = a.isParent
    ? (st.teacherId ? [st.teacherId] : [])
    : (await tx<{ userId: string }[]>`select user_id from guardians where student_id = ${studentId}`).map((g) => g.userId);
  if (to.length) {
    await enqueue(tx, schoolId, 'notify', {
      userIds: to, kind: 'message', title: a.isParent ? `Message about ${st.firstName}` : `${a.name} sent a message`,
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
    const [st] = await tx<{ id: string; name: string; sectionLabel: string }[]>`
      select st.id, trim(st.first_name || ' ' || st.last_name) as name, c.name || '-' || se.name as section_label
      from students st join sections se on se.id = st.section_id join classes c on c.id = se.class_id
      where st.id = ${studentId} and ${(await scopeOf(tx, a)).where}`;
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
    return tx`
      select st.id as student_id, trim(st.first_name || ' ' || st.last_name) as name, c.name || '-' || se.name as section_label,
        last.body as last_body, last.created_at as last_at,
        (select count(*)::int from messages m where m.student_id = st.id and m.from_parent
           and m.created_at > coalesce((select last_read_at from message_reads r where r.student_id = st.id and r.user_id = ${a.userId}), '-infinity')) as unread
      from students st join sections se on se.id = st.section_id join classes c on c.id = se.class_id
      left join lateral (select body, created_at from messages m where m.student_id = st.id order by created_at desc limit 1) last on true
      where ${scope.where} and st.status = 'active'
        and ${q ? tx`(st.first_name || ' ' || st.last_name) ilike ${'%' + q + '%'}` : tx`last.created_at is not null`}
      order by last.created_at desc nulls last, st.first_name limit 50`;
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

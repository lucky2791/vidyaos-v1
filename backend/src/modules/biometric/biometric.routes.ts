import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { and, asc, desc, eq, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { audit, isoDate, todayIn } from '../../core/util.js';
import { biometricDevices, biometricIds, biometricPunches, classes, roles, sections, students, users } from '../../db/schema.js';
import { getSettings } from '../settings/settings.service.js';
import { applyPunch } from './biometric.service.js';

const id = z.object({ id: z.string().uuid() });
const pin = z.string().trim().regex(/^[A-Za-z0-9]{1,24}$/, 'Letters and numbers only, as the machine shows it');
const serial = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{4,40}$/, 'Enter the serial number printed on the machine');

const studentName = sql<string | null>`nullif(trim(concat(${students.firstName}, ' ', ${students.lastName})), '')`;
const sectionLabel = sql<string | null>`case when ${students.id} is null then null else ${classes.name} || '-' || ${sections.name} end`;

export const biometricRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requirePerm('settings.write'));
  const tags = ['Biometric'];

  app.get('/biometric/setup', { schema: { tags, summary: 'The address to type into a machine' } },
    async () => ({ serverUrl: app.deps.config.DEVICE_SERVER_URL ?? app.deps.config.PUBLIC_APP_URL }));

  app.get('/biometric/devices', { schema: { tags, summary: 'Registered attendance machines' } },
    async (req) => withTenant(req, (tx) => orm(tx).select({
      id: biometricDevices.id, serial: biometricDevices.serial, name: biometricDevices.name, active: biometricDevices.active,
      lockedIp: biometricDevices.lockedIp, lastSeenAt: biometricDevices.lastSeenAt, lastSeenIp: biometricDevices.lastSeenIp,
    }).from(biometricDevices).orderBy(asc(biometricDevices.name))));

  app.post('/biometric/devices', { schema: { tags, summary: 'Register a machine by its serial number', body: z.object({ serial, name: z.string().trim().min(2).max(60) }) } },
    async (req, reply) => {
      const schoolId = schoolOf(req);
      const row = await withTenant(req, async (tx) => {
        // The serial is unique across schools; another school's row is invisible here, so rely on the key.
        const [made] = await orm(tx).insert(biometricDevices).values({ schoolId, serial: req.body.serial, name: req.body.name, createdBy: authOf(req).userId })
          .onConflictDoNothing({ target: biometricDevices.serial }).returning({ id: biometricDevices.id });
        if (!made) throw conflict('This serial number is already registered. If the machine is yours, contact VidyaOS support.');
        await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'biometric.device_added', entity: 'biometric_device', entityId: made.id, meta: { serial: req.body.serial } });
        return made;
      });
      return reply.status(201).send(row);
    });

  app.put('/biometric/devices/:id', { schema: { tags, summary: 'Rename, switch off, or lock a machine to the network it last called from', params: id,
    body: z.object({ name: z.string().trim().min(2).max(60).optional(), active: z.boolean().optional(), lock: z.boolean().optional() }) } },
  async (req) => withTenant(req, async (tx) => {
    const q = orm(tx);
    const [d] = await q.select({ lastSeenIp: biometricDevices.lastSeenIp }).from(biometricDevices).where(eq(biometricDevices.id, req.params.id));
    if (!d) throw notFound('Machine');
    const { lock, name, active } = req.body;
    if (lock && !d.lastSeenIp) throw badRequest('Switch the machine on first, so its network is known.');
    await q.update(biometricDevices).set({
      ...(name !== undefined ? { name } : {}), ...(active !== undefined ? { active } : {}),
      ...(lock !== undefined ? { lockedIp: lock ? d.lastSeenIp : null } : {}),
    }).where(eq(biometricDevices.id, req.params.id));
    await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'biometric.device_changed', entity: 'biometric_device', entityId: req.params.id, meta: req.body });
    return { ok: true };
  }));

  app.delete('/biometric/devices/:id', { schema: { tags, summary: 'Remove a machine and its punch log (attendance stays)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [gone] = await orm(tx).delete(biometricDevices).where(eq(biometricDevices.id, req.params.id)).returning({ serial: biometricDevices.serial });
      if (!gone) throw notFound('Machine');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'biometric.device_removed', entity: 'biometric_device', entityId: req.params.id, meta: { serial: gone.serial } });
      return { ok: true };
    }));

  app.get('/biometric/links', { schema: { tags, summary: 'Which machine number belongs to whom' } },
    async (req) => withTenant(req, (tx) => orm(tx).select({
      pin: biometricIds.pin, studentId: biometricIds.studentId, userId: biometricIds.userId,
      name: sql<string>`coalesce(${studentName}, ${users.name})`, admissionNo: students.admissionNo, sectionLabel,
    }).from(biometricIds)
      .leftJoin(students, eq(students.id, biometricIds.studentId))
      .leftJoin(classes, eq(classes.id, students.classId))
      .leftJoin(sections, eq(sections.id, students.sectionId))
      .leftJoin(users, eq(users.id, biometricIds.userId))
      .orderBy(sql`length(${biometricIds.pin})`, asc(biometricIds.pin))));

  app.post('/biometric/links', { schema: { tags, summary: 'Link machine numbers to students (admission number) or staff (email or phone)',
    body: z.object({ lines: z.array(z.object({ pin, who: z.string().trim().min(1).max(120) })).min(1).max(1000) }) } },
  async (req) => withTenant(req, async (tx) => {
    const q = orm(tx);
    const schoolId = schoolOf(req);
    const problems: { pin: string; who: string; reason: string }[] = [];
    let linked = 0;
    const today = todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);
    for (const line of req.body.lines) {
      const who = line.who.toLowerCase();
      const found = await q.select({ id: students.id }).from(students)
        .where(and(sql`lower(${students.admissionNo}) = ${who}`, eq(students.status, 'active')));
      const digits = who.replace(/\D/g, '');
      const staff = found.length ? [] : await q.select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
        .where(and(eq(users.schoolId, schoolId), ne(roles.key, 'parent'), eq(users.status, 'active'),
          or(sql`lower(${users.email}) = ${who}`, digits.length >= 10 ? sql`right(${users.phone}, 10) = ${digits.slice(-10)}` : undefined)));
      const matches = found.length + staff.length;
      if (matches !== 1) {
        problems.push({ ...line, reason: matches ? 'More than one person matches.' : 'No student with this admission number and no staff with this email or phone.' });
        continue;
      }
      const studentId = found[0]?.id ?? null;
      const userId = staff[0]?.id ?? null;
      // A person has one number: giving a new one replaces the old.
      await q.delete(biometricIds).where(studentId ? eq(biometricIds.studentId, studentId) : eq(biometricIds.userId, userId!));
      const [made] = await q.insert(biometricIds).values({ schoolId, pin: line.pin, studentId, userId })
        .onConflictDoNothing().returning({ pin: biometricIds.pin });
      if (!made) { problems.push({ ...line, reason: 'This number already belongs to someone else. Remove it first.' }); continue; }
      linked++;
      // Punches made today before the number was linked count now.
      const waiting = await q.select({ id: biometricPunches.id, date: biometricPunches.onDate, time: biometricPunches.atTime }).from(biometricPunches)
        .where(and(eq(biometricPunches.pin, line.pin), eq(biometricPunches.onDate, today), eq(biometricPunches.result, 'unknown')))
        .orderBy(asc(biometricPunches.punchedAt));
      for (const p of waiting) await applyPunch(tx, schoolId, p.id, { pin: line.pin, date: p.date, time: p.time });
    }
    if (linked) await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'biometric.linked', entity: 'biometric_id', meta: { count: linked } });
    return { linked, problems };
  }));

  app.delete('/biometric/links/:pin', { schema: { tags, summary: 'Unlink a machine number', params: z.object({ pin }) } },
    async (req) => withTenant(req, async (tx) => {
      const [gone] = await orm(tx).delete(biometricIds).where(eq(biometricIds.pin, req.params.pin)).returning({ pin: biometricIds.pin });
      if (!gone) throw notFound('Number');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'biometric.unlinked', entity: 'biometric_id', meta: { pin: gone.pin } });
      return { ok: true };
    }));

  app.get('/biometric/punches', { schema: { tags, summary: 'Punches of one day, newest first', querystring: z.object({ date: isoDate.optional() }) } },
    async (req) => withTenant(req, async (tx) => {
      const date = req.query.date ?? todayIn((await getSettings(tx, schoolOf(req), ['school.timezone']))['school.timezone']);
      const items = await orm(tx).select({
        id: biometricPunches.id, pin: biometricPunches.pin, atTime: biometricPunches.atTime, result: biometricPunches.result,
        device: biometricDevices.name, name: sql<string | null>`coalesce(${studentName}, ${users.name})`, sectionLabel,
      }).from(biometricPunches)
        .innerJoin(biometricDevices, eq(biometricDevices.id, biometricPunches.deviceId))
        .leftJoin(biometricIds, eq(biometricIds.pin, biometricPunches.pin))
        .leftJoin(students, eq(students.id, biometricIds.studentId))
        .leftJoin(classes, eq(classes.id, students.classId))
        .leftJoin(sections, eq(sections.id, students.sectionId))
        .leftJoin(users, eq(users.id, biometricIds.userId))
        .where(eq(biometricPunches.onDate, date))
        .orderBy(desc(biometricPunches.punchedAt)).limit(500);
      return { date, items };
    }));
};

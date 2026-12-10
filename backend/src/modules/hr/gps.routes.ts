/** Staff mark their own attendance from the app, only while they are at school. */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { audit, todayIn } from '../../core/util.js';
import { gpsRules, roles, staffAttendance, staffDevices, staffPunches, users } from '../../db/schema.js';
import { getSettings } from '../settings/settings.service.js';
import { distanceM, placeProblem } from './gps.domain.js';

const clockIn = (zone: string, at: Date) => at.toLocaleTimeString('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' });

const rulesOf = async (tx: Tx) => {
  const [r] = await orm(tx).select().from(gpsRules);
  return r ?? { enabled: false, lat: null, lng: null, radiusM: 150, lateAfter: '', checkOut: true, oneDevice: true };
};

const clock = async (tx: Tx, schoolId: string) => {
  const s = await getSettings(tx, schoolId, ['school.timezone', 'biometric.staff_late_after']);
  const zone = s['school.timezone'];
  return { zone, today: todayIn(zone), machineLateAfter: String(s['biometric.staff_late_after'] ?? '') };
};

const point = { lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) };

export const gpsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Phone attendance'];
  const manage = requirePerm('hr.manage');

  app.get('/hr/gps/me', { schema: { tags, summary: 'Whether I can check in, and what I have done today' } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const rules = await rulesOf(tx);
      const { zone, today } = await clock(tx, schoolOf(req));
      const q = orm(tx);
      const [p] = await q.select().from(staffPunches).where(and(eq(staffPunches.userId, a.userId), eq(staffPunches.date, today)));
      const [marked] = await q.select({ status: staffAttendance.status }).from(staffAttendance).where(and(eq(staffAttendance.userId, a.userId), eq(staffAttendance.date, today)));
      return {
        enabled: rules.enabled && rules.lat !== null, checkOut: rules.checkOut, radiusM: rules.radiusM, date: today,
        inTime: p ? clockIn(zone, p.inAt) : null, outTime: p?.outAt ? clockIn(zone, p.outAt) : null, status: marked?.status ?? null,
      };
    }));

  app.post('/hr/gps/punch', {
    schema: {
      tags, summary: 'Check in or out from where I am',
      body: z.object({ kind: z.enum(['in', 'out']), ...point, accuracy: z.number().min(0).max(100_000), mocked: z.boolean(), deviceId: z.string().trim().min(8).max(80), deviceName: z.string().trim().max(60).default('') }),
    },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    const rules = await rulesOf(tx);
    if (!rules.enabled || rules.lat === null || rules.lng === null) throw forbidden('Phone attendance is not switched on for your school.');
    const school = { lat: rules.lat, lng: rules.lng };
    const problem = placeProblem(school, rules.radiusM, b);
    if (problem) throw badRequest(problem);
    const q = orm(tx);
    if (rules.oneDevice) {
      const [own] = await q.select({ deviceId: staffDevices.deviceId }).from(staffDevices).where(eq(staffDevices.userId, a.userId));
      if (own && own.deviceId !== b.deviceId) throw forbidden('This is not your registered phone. Ask the office to reset it.');
      if (!own) {
        const made = await q.insert(staffDevices).values({ schoolId, userId: a.userId, deviceId: b.deviceId, deviceName: b.deviceName }).onConflictDoNothing().returning({ userId: staffDevices.userId });
        if (!made.length) throw forbidden('This phone is registered to another staff member.');
      }
    }
    // The time is the server's: a phone's clock can be set to anything.
    const { zone, today, machineLateAfter } = await clock(tx, schoolId);
    const away = distanceM(school, b);
    if (b.kind === 'out') {
      if (!rules.checkOut) throw badRequest('Check-out is not used at your school.');
      const [done] = await q.update(staffPunches).set({ outAt: sql`now()`, outDistanceM: away })
        .where(and(eq(staffPunches.userId, a.userId), eq(staffPunches.date, today), isNull(staffPunches.outAt))).returning({ at: staffPunches.outAt });
      if (!done) throw conflict('Check in first; check out only once a day.');
      return { time: clockIn(zone, done.at!), distanceM: away };
    }
    const [punch] = await q.insert(staffPunches).values({ schoolId, userId: a.userId, date: today, inDistanceM: away }).onConflictDoNothing().returning({ at: staffPunches.inAt });
    if (!punch) throw conflict('You have already checked in today.');
    const time = clockIn(zone, punch.at);
    const late = rules.lateAfter || machineLateAfter;
    // What the office marked by hand stays as it is.
    await q.insert(staffAttendance).values({ schoolId, userId: a.userId, date: today, status: late && time > late ? 'L' : 'P', markedBy: null }).onConflictDoNothing();
    const [now] = await q.select({ status: staffAttendance.status }).from(staffAttendance).where(and(eq(staffAttendance.userId, a.userId), eq(staffAttendance.date, today)));
    return { time, distanceM: away, status: now!.status };
  }));

  app.get('/hr/gps/settings', { preHandler: manage, schema: { tags, summary: "The school's circle, today's check-ins and registered phones" } },
    async (req) => withTenant(req, async (tx) => {
      const rules = await rulesOf(tx);
      const { zone, today } = await clock(tx, schoolOf(req));
      const q = orm(tx);
      const list = await q.select({
        userId: users.id, name: users.name, deviceName: staffDevices.deviceName, deviceId: staffDevices.deviceId,
        inAt: staffPunches.inAt, inDistanceM: staffPunches.inDistanceM, outAt: staffPunches.outAt,
      }).from(users)
        .innerJoin(roles, eq(roles.id, users.roleId))
        .leftJoin(staffDevices, eq(staffDevices.userId, users.id))
        .leftJoin(staffPunches, and(eq(staffPunches.userId, users.id), eq(staffPunches.date, today)))
        .where(and(ne(roles.key, 'parent'), eq(users.status, 'active'))).orderBy(asc(users.name));
      return {
        enabled: rules.enabled, lat: rules.lat, lng: rules.lng, radiusM: rules.radiusM, lateAfter: rules.lateAfter, checkOut: rules.checkOut, oneDevice: rules.oneDevice,
        today: list.filter((r) => r.inAt).map((r) => ({ userId: r.userId, name: r.name, inTime: clockIn(zone, r.inAt!), distanceM: r.inDistanceM!, outTime: r.outAt ? clockIn(zone, r.outAt) : null })),
        phones: list.filter((r) => r.deviceId).map((r) => ({ userId: r.userId, name: r.name, deviceName: r.deviceName ?? '' })),
      };
    }));

  app.put('/hr/gps/settings', {
    preHandler: manage,
    schema: {
      tags, summary: "Set the school's circle and switch phone attendance on or off",
      body: z.object({
        enabled: z.boolean(), lat: point.lat.nullable(), lng: point.lng.nullable(), radiusM: z.number().int().min(50).max(1000),
        lateAfter: z.string().regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 08:30.'), checkOut: z.boolean(), oneDevice: z.boolean(),
      }),
    },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    if (b.enabled && (b.lat === null || b.lng === null)) throw badRequest("Set the school's location first.");
    await orm(tx).insert(gpsRules).values({ schoolId, ...b }).onConflictDoUpdate({ target: gpsRules.schoolId, set: b });
    await audit(tx, req, { schoolId, userId: a.userId, action: 'gps_attendance.saved', entity: 'school', entityId: schoolId, meta: { enabled: b.enabled, radiusM: b.radiusM } });
    return b;
  }));

  app.delete('/hr/gps/devices/:id', { preHandler: manage, schema: { tags, summary: 'Let a staff member register a new phone', params: z.object({ id: z.string().uuid() }) } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const [gone] = await orm(tx).delete(staffDevices).where(eq(staffDevices.userId, req.params.id)).returning({ userId: staffDevices.userId });
      if (!gone) throw notFound('Registered phone');
      await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: 'gps_attendance.phone_reset', entity: 'user', entityId: gone.userId });
      return { ok: true };
    }));
};

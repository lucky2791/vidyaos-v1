import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, enqueue, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, arrayContains, asc, count, desc, eq, gt, isNull, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { busBoardings, busRiders, busRoutes, busStops, busTrips, classes, guardians, roles, sections, students, users } from '../../db/schema.js';

/** A trip nobody ended stops counting as running after this long. */
const MAX_TRIP_HOURS = 6;
const tripExpired = sql`now() - make_interval(hours => ${MAX_TRIP_HOURS})`;
const running = () => and(isNull(busTrips.endedAt), gt(busTrips.startedAt, tripExpired));
/** An ended trip keeps no location. */
const ended = { endedAt: sql`now()`, lat: null, lng: null, accuracyM: null, locatedAt: null };
const studentName = sql<string>`trim(${students.firstName} || ' ' || ${students.lastName})`;

const ridersOn = (tx: Tx) => orm(tx).select({ n: count() }).from(busRiders)
  .innerJoin(students, and(eq(students.id, busRiders.studentId), eq(students.status, 'active')))
  .where(eq(busRiders.routeId, busRoutes.id));

const id = z.object({ id: z.string().uuid() });
const routeBody = z.object({
  name: z.string().trim().min(2).max(60),
  vehicleNo: z.string().trim().min(2).max(20),
  driverId: z.string().uuid().nullable().default(null),
});

async function assertDriver(tx: Tx, userId: string) {
  const [ok] = await orm(tx).select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.id, userId), eq(users.status, 'active'), arrayContains(roles.permissions, ['transport.drive'])));
  if (!ok) throw badRequest('Choose a staff member with the Driver role.');
}

const stopsOf = (tx: Tx, routeId: string) => orm(tx).select({ id: busStops.id, name: busStops.name }).from(busStops)
  .where(eq(busStops.routeId, routeId)).orderBy(asc(busStops.seq));

/** Riders of a route in stop order, with their mark on the given trip. */
const ridersOf = (tx: Tx, routeId: string, tripId: string | null) => orm(tx).select({
  studentId: students.id, name: studentName, sectionLabel: sql<string>`${classes.name} || '-' || ${sections.name}`,
  stopId: busRiders.stopId, stopName: sql<string | null>`${busStops.name}`, status: busBoardings.status,
}).from(busRiders)
  .innerJoin(students, and(eq(students.id, busRiders.studentId), eq(students.status, 'active')))
  .innerJoin(sections, eq(sections.id, students.sectionId))
  .innerJoin(classes, eq(classes.id, sections.classId))
  .leftJoin(busStops, eq(busStops.id, busRiders.stopId))
  // Without a trip nothing matches, so every status is empty.
  .leftJoin(busBoardings, and(eq(busBoardings.studentId, busRiders.studentId), tripId ? eq(busBoardings.tripId, tripId) : sql`false`))
  .where(eq(busRiders.routeId, routeId))
  .orderBy(sql`${busStops.seq} nulls last`, asc(students.firstName), asc(students.lastName));

/** The bus of one student. The caller must already have checked the guardian link. */
export async function studentBus(tx: Tx, studentId: string) {
  const q = orm(tx);
  const [route] = await q.select({
    routeId: busRoutes.id, routeName: sql<string>`${busRoutes.name}`, vehicleNo: busRoutes.vehicleNo,
    driverName: sql<string | null>`${users.name}`, stopName: sql<string | null>`${busStops.name}`,
  }).from(busRiders)
    .innerJoin(busRoutes, eq(busRoutes.id, busRiders.routeId))
    .leftJoin(users, eq(users.id, busRoutes.driverId))
    .leftJoin(busStops, eq(busStops.id, busRiders.stopId))
    .where(eq(busRiders.studentId, studentId));
  if (!route) return { route: null, trip: null };
  const [trip] = await q.select({
    id: busTrips.id, direction: busTrips.direction, startedAt: busTrips.startedAt, lat: busTrips.lat, lng: busTrips.lng,
    accuracyM: busTrips.accuracyM, locatedAt: busTrips.locatedAt, childStatus: busBoardings.status, markedAt: busBoardings.markedAt,
  }).from(busTrips)
    .leftJoin(busBoardings, and(eq(busBoardings.tripId, busTrips.id), eq(busBoardings.studentId, studentId)))
    .where(and(eq(busTrips.routeId, route.routeId), running()));
  const { routeId: _hidden, ...info } = route;
  return { route: info, trip: trip ?? null };
}

export const transportRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  // Parents use /parent/children/:id/bus, which checks the guardian link.
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Transport'];
  const manage = requirePerm('transport.manage');
  const drive = requirePerm('transport.drive');

  // ── Office: routes, stops and riders ─────────────────────────────────────
  app.get('/transport/routes', { preHandler: manage, schema: { tags, summary: 'Bus routes with riders count and any running trip' } },
    async (req) => withTenant(req, async (tx) => orm(tx).select({
      id: busRoutes.id, name: busRoutes.name, vehicleNo: busRoutes.vehicleNo, driverId: busRoutes.driverId, driverName: users.name,
      riders: sql<number>`${ridersOn(tx)}`.mapWith(Number),
      direction: busTrips.direction, startedAt: busTrips.startedAt, lat: busTrips.lat, lng: busTrips.lng, locatedAt: busTrips.locatedAt,
    }).from(busRoutes)
      .leftJoin(users, eq(users.id, busRoutes.driverId))
      .leftJoin(busTrips, and(eq(busTrips.routeId, busRoutes.id), running()))
      .orderBy(asc(busRoutes.name))));

  app.get('/transport/drivers', { preHandler: manage, schema: { tags, summary: 'Staff who can be given a route' } },
    async (req) => withTenant(req, async (tx) => orm(tx).select({ id: users.id, name: users.name, phone: users.phone }).from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(and(eq(users.status, 'active'), arrayContains(roles.permissions, ['transport.drive'])))
      .orderBy(desc(sql`${roles.key} = 'driver'`), asc(users.name))));

  app.post('/transport/routes', { preHandler: manage, schema: { tags, summary: 'Add a bus route', body: routeBody } }, async (req, reply) => {
    const route = await withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const b = req.body;
      if (b.driverId) await assertDriver(tx, b.driverId);
      const [row] = await orm(tx).insert(busRoutes).values({ schoolId, name: b.name, vehicleNo: b.vehicleNo, driverId: b.driverId })
        .onConflictDoNothing({ target: [busRoutes.schoolId, busRoutes.name] }).returning({ id: busRoutes.id });
      if (!row) throw conflict('A route with this name already exists.');
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'transport.route_added', entity: 'bus_route', entityId: row.id });
      return row;
    });
    reply.status(201);
    return route;
  });

  app.put('/transport/routes/:id', { preHandler: manage, schema: { tags, summary: 'Edit a bus route', params: id, body: routeBody } },
    async (req) => withTenant(req, async (tx) => {
      const b = req.body;
      if (b.driverId) await assertDriver(tx, b.driverId);
      const q = orm(tx);
      const [taken] = await q.select({ id: busRoutes.id }).from(busRoutes).where(and(eq(busRoutes.name, b.name), ne(busRoutes.id, req.params.id)));
      if (taken) throw conflict('A route with this name already exists.');
      const [row] = await q.update(busRoutes).set({ name: b.name, vehicleNo: b.vehicleNo, driverId: b.driverId })
        .where(eq(busRoutes.id, req.params.id)).returning({ id: busRoutes.id });
      if (!row) throw notFound('Route');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'transport.route_updated', entity: 'bus_route', entityId: req.params.id });
      return { ok: true };
    }));

  app.delete('/transport/routes/:id', { preHandler: manage, schema: { tags, summary: 'Delete a bus route (its riders are removed)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [row] = await orm(tx).delete(busRoutes).where(eq(busRoutes.id, req.params.id)).returning({ name: busRoutes.name });
      if (!row) throw notFound('Route');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'transport.route_deleted', entity: 'bus_route', entityId: req.params.id, meta: { name: row.name } });
      return { ok: true };
    }));

  app.get('/transport/routes/:id', { preHandler: manage, schema: { tags, summary: 'Stops and riders of a route', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [route] = await orm(tx).select({ id: busRoutes.id, name: busRoutes.name, vehicleNo: busRoutes.vehicleNo, driverId: busRoutes.driverId })
        .from(busRoutes).where(eq(busRoutes.id, req.params.id));
      if (!route) throw notFound('Route');
      return { ...route, stops: await stopsOf(tx, req.params.id), riders: await ridersOf(tx, req.params.id, null) };
    }));

  app.put('/transport/routes/:id/stops', {
    preHandler: manage,
    schema: { tags, summary: 'Save the stops of a route, in order', params: id, body: z.object({ stops: z.array(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(2).max(60) })).max(60) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const schoolId = schoolOf(req);
    const routeId = req.params.id;
    const q = orm(tx);
    const [route] = await q.select({ id: busRoutes.id }).from(busRoutes).where(eq(busRoutes.id, routeId)).for('update');
    if (!route) throw notFound('Route');
    const keep: string[] = [];
    for (const [seq, stop] of req.body.stops.entries()) {
      if (stop.id) {
        const [row] = await q.update(busStops).set({ name: stop.name, seq }).where(and(eq(busStops.id, stop.id), eq(busStops.routeId, routeId))).returning({ id: busStops.id });
        if (!row) throw notFound('Stop');
        keep.push(stop.id);
      } else {
        const [row] = await q.insert(busStops).values({ schoolId, routeId, name: stop.name, seq }).returning({ id: busStops.id });
        keep.push(row!.id);
      }
    }
    await q.delete(busStops).where(and(eq(busStops.routeId, routeId), keep.length ? notInArray(busStops.id, keep) : undefined));
    return stopsOf(tx, routeId);
  }));

  app.put('/transport/riders/:id', {
    preHandler: manage,
    schema: { tags, summary: 'Put a student on a route (moves them if they were on another)', params: id, body: z.object({ routeId: z.string().uuid(), stopId: z.string().uuid().nullable().default(null) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const { routeId, stopId } = req.body;
    const q = orm(tx);
    const [student] = await q.select({ id: students.id }).from(students).where(and(eq(students.id, req.params.id), eq(students.status, 'active')));
    if (!student) throw notFound('Student');
    const [route] = await q.select({ id: busRoutes.id }).from(busRoutes).where(eq(busRoutes.id, routeId));
    if (!route) throw notFound('Route');
    if (stopId) {
      const [stop] = await q.select({ id: busStops.id }).from(busStops).where(and(eq(busStops.id, stopId), eq(busStops.routeId, routeId)));
      if (!stop) throw badRequest('That stop is not on this route.');
    }
    await q.insert(busRiders).values({ studentId: req.params.id, schoolId: schoolOf(req), routeId, stopId })
      .onConflictDoUpdate({ target: busRiders.studentId, set: { routeId, stopId } });
    return { ok: true };
  }));

  app.delete('/transport/riders/:id', { preHandler: manage, schema: { tags, summary: 'Take a student off the bus', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [gone] = await orm(tx).delete(busRiders).where(eq(busRiders.studentId, req.params.id)).returning({ id: busRiders.studentId });
      if (!gone) throw notFound('Student on a bus');
      return { ok: true };
    }));

  // ── Driver: trips ────────────────────────────────────────────────────────
  app.get('/driver/today', { preHandler: drive, schema: { tags, summary: 'My routes, and the trip I am running' } },
    async (req) => withTenant(req, async (tx) => {
      const userId = authOf(req).userId;
      const q = orm(tx);
      const routes = await q.select({ id: busRoutes.id, name: busRoutes.name, vehicleNo: busRoutes.vehicleNo, riders: sql<number>`${ridersOn(tx)}`.mapWith(Number) })
        .from(busRoutes).where(eq(busRoutes.driverId, userId)).orderBy(asc(busRoutes.name));
      const [trip] = await q.select({
        id: busTrips.id, routeId: busTrips.routeId, routeName: sql<string>`${busRoutes.name}`, vehicleNo: busRoutes.vehicleNo,
        direction: busTrips.direction, startedAt: busTrips.startedAt, locatedAt: busTrips.locatedAt,
      }).from(busTrips).innerJoin(busRoutes, eq(busRoutes.id, busTrips.routeId)).where(and(eq(busTrips.driverId, userId), running()));
      return { routes, trip: trip ? { ...trip, riders: await ridersOf(tx, trip.routeId, trip.id) } : null };
    }));

  app.post('/driver/trips', {
    preHandler: drive,
    schema: { tags, summary: 'Start a trip on my route', body: z.object({ routeId: z.string().uuid(), direction: z.enum(['pickup', 'drop']) }) },
  }, async (req, reply) => {
    const trip = await withTenant(req, async (tx) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      const { routeId, direction } = req.body;
      const q = orm(tx);
      const [route] = await q.select({ name: busRoutes.name }).from(busRoutes).where(and(eq(busRoutes.id, routeId), eq(busRoutes.driverId, a.userId)));
      if (!route) throw notFound('Route');
      // Close trips that were never ended, so they do not block a new one.
      await q.update(busTrips).set(ended)
        .where(and(isNull(busTrips.endedAt), or(eq(busTrips.routeId, routeId), eq(busTrips.driverId, a.userId)), lte(busTrips.startedAt, tripExpired)));
      const s = await getSettings(tx, schoolId, ['school.timezone']);
      const [row] = await q.insert(busTrips).values({ schoolId, routeId, driverId: a.userId, direction, tripDate: todayIn(s['school.timezone']) })
        .onConflictDoNothing().returning({ id: busTrips.id });
      if (!row) throw conflict('A trip is already running. End it first.');
      const parents = await q.selectDistinct({ userId: guardians.userId }).from(busRiders)
        .innerJoin(students, and(eq(students.id, busRiders.studentId), eq(students.status, 'active')))
        .innerJoin(guardians, eq(guardians.studentId, busRiders.studentId))
        .where(eq(busRiders.routeId, routeId));
      if (parents.length) {
        await enqueue(tx, schoolId, 'notify', {
          userIds: parents.map((p) => p.userId), kind: 'bus', title: 'The school bus has started',
          body: `${route.name} · ${direction === 'pickup' ? 'morning pickup' : 'going home'}. Open the app to follow it.`, link: '/bus',
        });
      }
      await audit(tx, req, { schoolId, userId: a.userId, action: 'transport.trip_started', entity: 'bus_trip', entityId: row.id, meta: { direction } });
      return row;
    });
    reply.status(201);
    return trip;
  });

  app.post('/driver/trips/:id/location', {
    preHandler: drive,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: { tags, summary: 'Send the bus position of my running trip', params: id, body: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100_000).default(0) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const [row] = await orm(tx).update(busTrips).set({ lat: req.body.lat, lng: req.body.lng, accuracyM: req.body.accuracy, locatedAt: sql`now()` })
      .where(and(eq(busTrips.id, req.params.id), eq(busTrips.driverId, authOf(req).userId), running())).returning({ id: busTrips.id });
    if (!row) throw conflict('This trip is not running.');
    return { ok: true };
  }));

  app.put('/driver/trips/:id/riders/:studentId', {
    preHandler: drive,
    schema: { tags, summary: 'Mark a rider as on board, got off, or not coming (null clears)', params: z.object({ id: z.string().uuid(), studentId: z.string().uuid() }), body: z.object({ status: z.enum(['boarded', 'dropped', 'absent']).nullable() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const schoolId = schoolOf(req);
    const { id: tripId, studentId } = req.params;
    const status = req.body.status;
    const q = orm(tx);
    const [trip] = await q.select({ routeId: busTrips.routeId }).from(busTrips)
      .where(and(eq(busTrips.id, tripId), eq(busTrips.driverId, authOf(req).userId), running())).for('update');
    if (!trip) throw conflict('This trip is not running.');
    const [rider] = await q.select({ firstName: students.firstName }).from(busRiders).innerJoin(students, eq(students.id, busRiders.studentId))
      .where(and(eq(busRiders.routeId, trip.routeId), eq(busRiders.studentId, studentId)));
    if (!rider) throw notFound('Student on this route');
    const mark = and(eq(busBoardings.tripId, tripId), eq(busBoardings.studentId, studentId));
    const [before] = await q.select({ status: busBoardings.status }).from(busBoardings).where(mark);
    if (!status) {
      await q.delete(busBoardings).where(mark);
      return { ok: true };
    }
    await q.insert(busBoardings).values({ tripId, studentId, schoolId, status })
      .onConflictDoUpdate({ target: [busBoardings.tripId, busBoardings.studentId], set: { status, markedAt: sql`now()` } });
    if (status !== before?.status && status !== 'absent') {
      const family = await q.select({ userId: guardians.userId }).from(guardians).where(eq(guardians.studentId, studentId));
      if (family.length) {
        await enqueue(tx, schoolId, 'notify', {
          userIds: family.map((g) => g.userId), kind: 'bus',
          title: status === 'boarded' ? `${rider.firstName} is on the bus` : `${rider.firstName} got off the bus`,
          body: 'Marked by the driver just now.', link: `/bus?child=${studentId}`,
        });
      }
    }
    return { ok: true };
  }));

  app.post('/driver/trips/:id/end', { preHandler: drive, schema: { tags, summary: 'End my trip (its location is removed)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const [row] = await orm(tx).update(busTrips).set(ended)
        .where(and(eq(busTrips.id, req.params.id), eq(busTrips.driverId, a.userId), isNull(busTrips.endedAt))).returning({ id: busTrips.id });
      if (!row) throw conflict('This trip has already ended.');
      await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: 'transport.trip_ended', entity: 'bus_trip', entityId: req.params.id });
      return { ok: true };
    }));
};

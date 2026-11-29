import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { audit, enqueue, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';

/** A trip nobody ended stops counting as running after this long. */
const MAX_TRIP_HOURS = 6;
const running = (tx: Tx) => tx`t.ended_at is null and t.started_at > now() - make_interval(hours => ${MAX_TRIP_HOURS})`;

const id = z.object({ id: z.string().uuid() });
const routeBody = z.object({
  name: z.string().trim().min(2).max(60),
  vehicleNo: z.string().trim().min(2).max(20),
  driverId: z.string().uuid().nullable().default(null),
});

async function assertDriver(tx: Tx, userId: string) {
  const [ok] = await tx`select 1 from users u join roles r on r.id = u.role_id
    where u.id = ${userId} and u.status = 'active' and 'transport.drive' = any(r.permissions)`;
  if (!ok) throw badRequest('Choose a staff member with the Driver role.');
}

const stopsOf = (tx: Tx, routeId: string) => tx`select id, name from bus_stops where route_id = ${routeId} order by seq`;

/** Riders of a route in stop order, with their mark on the given trip. */
const ridersOf = (tx: Tx, routeId: string, tripId: string | null) => tx`
  select st.id as student_id, trim(st.first_name || ' ' || st.last_name) as name, c.name || '-' || se.name as section_label,
    r.stop_id, s.name as stop_name, b.status
  from bus_riders r join students st on st.id = r.student_id and st.status = 'active'
  join sections se on se.id = st.section_id join classes c on c.id = se.class_id
  left join bus_stops s on s.id = r.stop_id
  left join bus_boardings b on b.student_id = r.student_id and b.trip_id = ${tripId}
  where r.route_id = ${routeId} order by s.seq nulls last, st.first_name, st.last_name`;

/** The bus of one student. The caller must already have checked the guardian link. */
export async function studentBus(tx: Tx, studentId: string) {
  const [route] = await tx<{ routeId: string; routeName: string; vehicleNo: string; driverName: string | null; stopName: string | null }[]>`
    select ro.id as route_id, ro.name as route_name, ro.vehicle_no, u.name as driver_name, s.name as stop_name
    from bus_riders r join bus_routes ro on ro.id = r.route_id left join users u on u.id = ro.driver_id left join bus_stops s on s.id = r.stop_id
    where r.student_id = ${studentId}`;
  if (!route) return { route: null, trip: null };
  const [trip] = await tx`
    select t.id, t.direction, t.started_at, t.lat, t.lng, t.accuracy_m, t.located_at, b.status as child_status, b.marked_at
    from bus_trips t left join bus_boardings b on b.trip_id = t.id and b.student_id = ${studentId}
    where t.route_id = ${route.routeId} and ${running(tx)}`;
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
    async (req) => withTenant(req, async (tx) => tx`
      select ro.id, ro.name, ro.vehicle_no, ro.driver_id, u.name as driver_name,
        (select count(*)::int from bus_riders r join students st on st.id = r.student_id and st.status = 'active' where r.route_id = ro.id) as riders,
        t.direction, t.started_at, t.lat, t.lng, t.located_at
      from bus_routes ro left join users u on u.id = ro.driver_id
      left join bus_trips t on t.route_id = ro.id and ${running(tx)}
      order by ro.name`));

  app.get('/transport/drivers', { preHandler: manage, schema: { tags, summary: 'Staff who can be given a route' } },
    async (req) => withTenant(req, async (tx) => tx`
      select u.id, u.name, u.phone from users u join roles r on r.id = u.role_id
      where u.status = 'active' and 'transport.drive' = any(r.permissions) order by (r.key = 'driver') desc, u.name`));

  app.post('/transport/routes', { preHandler: manage, schema: { tags, summary: 'Add a bus route', body: routeBody } }, async (req, reply) => {
    const route = await withTenant(req, async (tx) => {
      const schoolId = schoolOf(req);
      const b = req.body;
      if (b.driverId) await assertDriver(tx, b.driverId);
      const [row] = await tx<{ id: string }[]>`insert into bus_routes (school_id, name, vehicle_no, driver_id)
        values (${schoolId}, ${b.name}, ${b.vehicleNo}, ${b.driverId}) on conflict (school_id, name) do nothing returning id`;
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
      const [taken] = await tx`select 1 from bus_routes where name = ${b.name} and id <> ${req.params.id}`;
      if (taken) throw conflict('A route with this name already exists.');
      const [row] = await tx`update bus_routes set name = ${b.name}, vehicle_no = ${b.vehicleNo}, driver_id = ${b.driverId}
        where id = ${req.params.id} returning id`;
      if (!row) throw notFound('Route');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'transport.route_updated', entity: 'bus_route', entityId: req.params.id });
      return { ok: true };
    }));

  app.delete('/transport/routes/:id', { preHandler: manage, schema: { tags, summary: 'Delete a bus route (its riders are removed)', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [row] = await tx`delete from bus_routes where id = ${req.params.id} returning name`;
      if (!row) throw notFound('Route');
      await audit(tx, req, { schoolId: schoolOf(req), userId: authOf(req).userId, action: 'transport.route_deleted', entity: 'bus_route', entityId: req.params.id, meta: { name: row.name } });
      return { ok: true };
    }));

  app.get('/transport/routes/:id', { preHandler: manage, schema: { tags, summary: 'Stops and riders of a route', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [route] = await tx`select id, name, vehicle_no, driver_id from bus_routes where id = ${req.params.id}`;
      if (!route) throw notFound('Route');
      return { ...route, stops: await stopsOf(tx, req.params.id), riders: await ridersOf(tx, req.params.id, null) };
    }));

  app.put('/transport/routes/:id/stops', {
    preHandler: manage,
    schema: { tags, summary: 'Save the stops of a route, in order', params: id, body: z.object({ stops: z.array(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(2).max(60) })).max(60) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const schoolId = schoolOf(req);
    const routeId = req.params.id;
    const [route] = await tx`select 1 from bus_routes where id = ${routeId} for update`;
    if (!route) throw notFound('Route');
    const keep: string[] = [];
    for (const [seq, stop] of req.body.stops.entries()) {
      if (stop.id) {
        const [row] = await tx`update bus_stops set name = ${stop.name}, seq = ${seq} where id = ${stop.id} and route_id = ${routeId} returning id`;
        if (!row) throw notFound('Stop');
        keep.push(stop.id);
      } else {
        const [row] = await tx<{ id: string }[]>`insert into bus_stops (school_id, route_id, name, seq) values (${schoolId}, ${routeId}, ${stop.name}, ${seq}) returning id`;
        keep.push(row.id);
      }
    }
    await tx`delete from bus_stops where route_id = ${routeId} ${keep.length ? tx`and id not in ${tx(keep)}` : tx``}`;
    return stopsOf(tx, routeId);
  }));

  app.put('/transport/riders/:id', {
    preHandler: manage,
    schema: { tags, summary: 'Put a student on a route (moves them if they were on another)', params: id, body: z.object({ routeId: z.string().uuid(), stopId: z.string().uuid().nullable().default(null) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const { routeId, stopId } = req.body;
    const [student] = await tx`select 1 from students where id = ${req.params.id} and status = 'active'`;
    if (!student) throw notFound('Student');
    const [route] = await tx`select 1 from bus_routes where id = ${routeId}`;
    if (!route) throw notFound('Route');
    if (stopId) {
      const [stop] = await tx`select 1 from bus_stops where id = ${stopId} and route_id = ${routeId}`;
      if (!stop) throw badRequest('That stop is not on this route.');
    }
    await tx`insert into bus_riders (student_id, school_id, route_id, stop_id) values (${req.params.id}, ${schoolOf(req)}, ${routeId}, ${stopId})
      on conflict (student_id) do update set route_id = excluded.route_id, stop_id = excluded.stop_id`;
    return { ok: true };
  }));

  app.delete('/transport/riders/:id', { preHandler: manage, schema: { tags, summary: 'Take a student off the bus', params: id } },
    async (req) => withTenant(req, async (tx) => {
      await tx`delete from bus_riders where student_id = ${req.params.id}`;
      return { ok: true };
    }));

  // ── Driver: trips ────────────────────────────────────────────────────────
  app.get('/driver/today', { preHandler: drive, schema: { tags, summary: 'My routes, and the trip I am running' } },
    async (req) => withTenant(req, async (tx) => {
      const userId = authOf(req).userId;
      const routes = await tx<{ id: string }[]>`select ro.id, ro.name, ro.vehicle_no,
          (select count(*)::int from bus_riders r join students st on st.id = r.student_id and st.status = 'active' where r.route_id = ro.id) as riders
        from bus_routes ro where ro.driver_id = ${userId} order by ro.name`;
      const [trip] = await tx<{ id: string; routeId: string }[]>`
        select t.id, t.route_id, ro.name as route_name, ro.vehicle_no, t.direction, t.started_at, t.located_at
        from bus_trips t join bus_routes ro on ro.id = t.route_id where t.driver_id = ${userId} and ${running(tx)}`;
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
      const [route] = await tx<{ name: string }[]>`select name from bus_routes where id = ${routeId} and driver_id = ${a.userId}`;
      if (!route) throw notFound('Route');
      // Close trips that were never ended, so they do not block a new one.
      await tx`update bus_trips set ended_at = now(), lat = null, lng = null, accuracy_m = null, located_at = null
        where ended_at is null and (route_id = ${routeId} or driver_id = ${a.userId}) and started_at <= now() - make_interval(hours => ${MAX_TRIP_HOURS})`;
      const s = await getSettings(tx, schoolId, ['school.timezone']);
      const [row] = await tx<{ id: string }[]>`insert into bus_trips (school_id, route_id, driver_id, direction, trip_date)
        values (${schoolId}, ${routeId}, ${a.userId}, ${direction}, ${todayIn(s['school.timezone'])})
        on conflict do nothing returning id`;
      if (!row) throw conflict('A trip is already running. End it first.');
      const parents = await tx<{ userId: string }[]>`
        select distinct g.user_id from bus_riders r join students st on st.id = r.student_id and st.status = 'active'
        join guardians g on g.student_id = r.student_id where r.route_id = ${routeId}`;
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
    const [row] = await tx`update bus_trips t set lat = ${req.body.lat}, lng = ${req.body.lng}, accuracy_m = ${req.body.accuracy}, located_at = now()
      where t.id = ${req.params.id} and t.driver_id = ${authOf(req).userId} and ${running(tx)} returning t.id`;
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
    const [trip] = await tx<{ routeId: string }[]>`select t.route_id from bus_trips t
      where t.id = ${tripId} and t.driver_id = ${authOf(req).userId} and ${running(tx)} for update`;
    if (!trip) throw conflict('This trip is not running.');
    const [rider] = await tx<{ firstName: string }[]>`select st.first_name from bus_riders r join students st on st.id = r.student_id
      where r.route_id = ${trip.routeId} and r.student_id = ${studentId}`;
    if (!rider) throw notFound('Student on this route');
    const [before] = await tx<{ status: string }[]>`select status from bus_boardings where trip_id = ${tripId} and student_id = ${studentId}`;
    if (!status) {
      await tx`delete from bus_boardings where trip_id = ${tripId} and student_id = ${studentId}`;
      return { ok: true };
    }
    await tx`insert into bus_boardings (trip_id, student_id, school_id, status) values (${tripId}, ${studentId}, ${schoolId}, ${status})
      on conflict (trip_id, student_id) do update set status = excluded.status, marked_at = now()`;
    if (status !== before?.status && status !== 'absent') {
      const guardians = await tx<{ userId: string }[]>`select user_id from guardians where student_id = ${studentId}`;
      if (guardians.length) {
        await enqueue(tx, schoolId, 'notify', {
          userIds: guardians.map((g) => g.userId), kind: 'bus',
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
      const [row] = await tx`update bus_trips set ended_at = now(), lat = null, lng = null, accuracy_m = null, located_at = null
        where id = ${req.params.id} and driver_id = ${a.userId} and ended_at is null returning id`;
      if (!row) throw conflict('This trip has already ended.');
      await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: 'transport.trip_ended', entity: 'bus_trip', entityId: req.params.id });
      return { ok: true };
    }));
};

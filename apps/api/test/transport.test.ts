import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, ownerDb, parentLogin, worker } from './helpers.js';

describe('school bus', () => {
  let admin: string, teacher: string, driver: string, other: string, parent: string;
  let child: any, route: any, tripId: string, riderId: string;
  const bus = () => call(parent, 'GET', `/api/parent/children/${child.id}/bus`);

  beforeAll(async () => {
    admin = await login('admin@kvp.school');
    teacher = await login('teacher@kvp.school');
    driver = await login('driver@kvp.school');
    other = await login('admin@gvc.school');
    parent = await parentLogin();
    child = (await call(parent, 'GET', '/api/parent/home')).body.children[0];
    route = (await call(admin, 'GET', '/api/transport/routes')).body[0];
    riderId = child.id;
  });
  afterAll(closeApp);

  it('keeps each screen to the right people and the right school', async () => {
    expect(route).toMatchObject({ name: 'Route 1 · Sigra', driverName: 'Ramesh Yadav' });
    for (const token of [teacher, parent, driver]) expect((await call(token, 'GET', '/api/transport/routes')).status).toBe(403);
    expect((await call(teacher, 'GET', '/api/driver/today')).status).toBe(403);
    expect((await call(driver, 'GET', '/api/students')).status).toBe(403);
    expect((await call(driver, 'GET', '/api/dashboard')).status).toBe(403);
    expect((await call(other, 'GET', `/api/transport/routes/${route.id}`)).status).toBe(404);
    expect((await call(other, 'PUT', `/api/transport/riders/${riderId}`, { routeId: route.id })).status).toBe(404);
    expect((await call(other, 'GET', '/api/transport/routes')).body).toEqual([]);
  });

  it('manages routes, stops and riders', async () => {
    expect((await call(admin, 'POST', '/api/transport/routes', { name: route.name, vehicleNo: 'UP65 X 1' })).status).toBe(409);
    const teacherId = (await call(teacher, 'GET', '/api/auth/me')).body.user.id;
    expect((await call(admin, 'POST', '/api/transport/routes', { name: 'Route 2', vehicleNo: 'UP65 X 2', driverId: teacherId })).status).toBe(400);
    const made = await call(admin, 'POST', '/api/transport/routes', { name: 'Route 2', vehicleNo: 'UP65 X 2' });
    expect(made.status).toBe(201);
    const url = `/api/transport/routes/${made.body.id}`;
    const stops = (await call(admin, 'PUT', `${url}/stops`, { stops: [{ name: 'Lanka' }, { name: 'Assi' }] })).body;
    expect(stops.map((s: any) => s.name)).toEqual(['Lanka', 'Assi']);
    const reordered = (await call(admin, 'PUT', `${url}/stops`, { stops: [{ id: stops[1].id, name: 'Assi Ghat' }] })).body;
    expect(reordered).toEqual([{ id: stops[1].id, name: 'Assi Ghat' }]);
    // A stop of another route is refused.
    expect((await call(admin, 'PUT', `/api/transport/riders/${riderId}`, { routeId: route.id, stopId: stops[1].id })).status).toBe(400);
    expect((await call(admin, 'DELETE', url)).status).toBe(200);
  });

  it('runs a trip: start, position, boarding, end', async () => {
    expect((await bus()).body).toMatchObject({ route: { routeName: route.name, vehicleNo: 'UP65 AB 1234' }, trip: null });
    const started = await call(driver, 'POST', '/api/driver/trips', { routeId: route.id, direction: 'pickup' });
    expect(started.status).toBe(201);
    tripId = started.body.id;
    expect((await call(driver, 'POST', '/api/driver/trips', { routeId: route.id, direction: 'drop' })).status).toBe(409);
    expect((await call(admin, 'POST', `/api/driver/trips/${tripId}/location`, { lat: 25.3, lng: 82.98 })).status).toBe(409);
    expect((await call(driver, 'POST', `/api/driver/trips/${tripId}/location`, { lat: 95, lng: 82.98 })).status).toBe(400);
    expect((await call(driver, 'POST', `/api/driver/trips/${tripId}/location`, { lat: 25.3, lng: 82.98, accuracy: 12 })).status).toBe(200);
    expect((await bus()).body.trip).toMatchObject({ lat: 25.3, lng: 82.98, childStatus: null });

    const mark = (status: string | null, student = riderId) => call(driver, 'PUT', `/api/driver/trips/${tripId}/riders/${student}`, { status });
    expect((await mark('boarded')).status).toBe(200);
    expect((await mark('boarded')).status).toBe(200); // a retry does not notify twice
    expect((await bus()).body.trip.childStatus).toBe('boarded');
    const outsider = (await call(admin, 'GET', '/api/students?pageSize=200')).body.items.at(-1);
    expect((await mark('boarded', outsider.id)).status).toBe(404);
    const today = (await call(driver, 'GET', '/api/driver/today')).body;
    expect(today.trip.riders.find((r: any) => r.studentId === riderId).status).toBe('boarded');

    const w = worker(await getApp());
    while ((await w.tick()) > 0);
    const notes = (await call(parent, 'GET', '/api/notifications')).raw;
    expect(notes).toContain('The school bus has started');
    expect(notes.split(`${child.firstName} is on the bus`)).toHaveLength(2);

    expect((await call(driver, 'POST', `/api/driver/trips/${tripId}/end`)).status).toBe(200);
    expect((await call(driver, 'POST', `/api/driver/trips/${tripId}/end`)).status).toBe(409);
    expect((await mark('dropped')).status).toBe(409);
    expect((await call(driver, 'POST', `/api/driver/trips/${tripId}/location`, { lat: 25.3, lng: 82.98 })).status).toBe(409);
    expect((await bus()).body.trip).toBeNull();
    const db = ownerDb();
    const [kept] = await db.system((tx) => tx<any[]>`select lat, lng from bus_trips where id = ${tripId}`);
    await db.close();
    expect(kept).toEqual({ lat: null, lng: null });
  });

  it('does not let a forgotten trip block the next one or stay visible', async () => {
    const first = (await call(driver, 'POST', '/api/driver/trips', { routeId: route.id, direction: 'pickup' })).body.id;
    const db = ownerDb();
    await db.system((tx) => tx`update bus_trips set started_at = now() - interval '7 hours' where id = ${first}`);
    await db.close();
    expect((await bus()).body.trip).toBeNull();
    const next = await call(driver, 'POST', '/api/driver/trips', { routeId: route.id, direction: 'drop' });
    expect(next.status).toBe(201);
    await call(driver, 'POST', `/api/driver/trips/${next.body.id}/end`);
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { labelOf, suggest, usable } from '../src/modules/schools/subdomain.js';
import { PASSWORD, call, closeApp, config, getApp, login, ownerDb } from './helpers.js';

const owner = ownerDb();
let admin: string;
let kvp: string;

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  kvp = (await owner.sql<{ id: string }[]>`select id from schools where name like 'Kashi%'`)[0]!.id;
});
afterAll(async () => {
  await owner.sql`update schools set subdomain = null`;
  await owner.close();
  await closeApp();
});

describe('school web addresses', () => {
  it('reads only real school labels from a host name', () => {
    expect(labelOf('kvp.vidyaos.in', 'vidyaos.in')).toBe('kvp');
    expect(labelOf('KVP.localhost:4173', 'localhost')).toBe('kvp');
    for (const host of ['vidyaos.in', 'www.vidyaos.in', 'api.vidyaos.in', 'a.kvp.vidyaos.in', 'kvp.other.in', 'kvpvidyaos.in', undefined]) expect(labelOf(host, 'vidyaos.in')).toBeNull();
    expect(labelOf('kvp.vidyaos.in', undefined)).toBeNull();
    expect([usable('ab'), usable('-ab'), usable('a--b'), usable('admin'), usable('st-marys')]).toEqual([false, false, false, false, true]);
    expect(suggest('Kashi Vidya Peeth Public School', 'Varanasi')).toBe('kvpps-varanasi');
  });

  it('is chosen by the school itself; names are unique and reserved ones refused', async () => {
    expect((await call(admin, 'PUT', '/api/school/web-address', { subdomain: 'admin' })).status).toBe(400);
    expect((await call(admin, 'PUT', '/api/school/web-address', { subdomain: 'No Spaces' })).status).toBe(400);
    expect((await call(await login('teacher@kvp.school'), 'PUT', '/api/school/web-address', { subdomain: 'kvp' })).status).toBe(403);
    const r = await call(admin, 'PUT', '/api/school/web-address', { subdomain: 'kvp-school' });
    expect(r.status).toBe(200);
    expect(r.body.subdomain).toBe('kvp-school');
    await owner.sql`update schools set subdomain = 'taken-name' where id <> ${kvp} and id = (select id from schools where id <> ${kvp} limit 1)`;
    expect((await call(admin, 'PUT', '/api/school/web-address', { subdomain: 'taken-name' })).status).toBe(409);
  });

  it('shows that school on its address and signs in to that school', async () => {
    const app = await buildApp({ ...config, BASE_DOMAIN: 'vidyaos.test', PUBLIC_APP_URL: 'https://vidyaos.test' }, { logger: false });
    await app.ready();
    const get = (url: string, host: string) => app.inject({ method: 'GET', url, headers: { host } });
    const brand = (await get('/api/public/school-brand', 'kvp-school.vidyaos.test')).json();
    expect(brand.school.name).toContain('Kashi');
    expect((await get('/api/public/school-brand', 'vidyaos.test')).json().school).toBeNull();
    expect((await get('/api/public/domain-allowed?domain=kvp-school.vidyaos.test', 'x')).statusCode).toBe(200);
    expect((await get('/api/public/domain-allowed?domain=nobody.vidyaos.test', 'x')).statusCode).toBe(404);
    expect((await get('/api/public/domain-allowed?domain=evil.example', 'x')).statusCode).toBe(404);

    // A parent of two schools is not asked to choose on a school's own address.
    const signIn = (host: string, identifier: string) => app.inject({ method: 'POST', url: '/api/auth/login', headers: { host }, payload: { identifier, password: PASSWORD } }).then((x) => ({ status: x.statusCode, body: x.json() }));
    expect((await signIn('vidyaos.test', '9876500001')).body.needsProfile).toBe(true);
    const there = await signIn('kvp-school.vidyaos.test', '9876500001');
    expect(there.body.accessToken).toBeTruthy();
    const me = (await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${there.body.accessToken}` } })).json();
    expect(me.school.id).toBe(kvp);
    // Someone who does not belong to the school cannot sign in there.
    expect((await signIn('kvp-school.vidyaos.test', 'admin@ethersoftex.org')).status).toBe(401);
    await app.close();
  });
});

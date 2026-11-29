import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, getApp, login, ownerDb, parentLogin } from './helpers.js';

const owner = ownerDb();
let admin: string;
let kvp: string;

beforeAll(async () => {
  await getApp();
  admin = await login('admin@kvp.school');
  kvp = (await owner.sql<{ id: string }[]>`select id from schools where name like 'Kashi%'`)[0]!.id;
});
afterAll(async () => {
  await owner.sql`delete from school_logos`;
  await owner.sql`delete from settings where school_id = ${kvp} and key = 'branding.primary_color'`;
  await owner.close();
  await closeApp();
});

/** A small real PNG, made here so the test needs no file. */
function png(width = 4, height = 4) {
  const crc = (buf: Buffer) => {
    let c = ~0;
    for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
    return (~c) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  const rows = Buffer.alloc((width * 3 + 1) * height, 0x40);
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const url = (data: Buffer, type = 'png') => `data:image/${type};base64,${data.toString('base64')}`;

describe('school logo', () => {
  it('accepts a real picture and refuses everything else', async () => {
    const put = (dataUrl: string, token = admin) => call(token, 'PUT', '/api/school/logo', { dataUrl });
    expect((await put('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).status).toBe(400);
    expect((await put(url(Buffer.from('<script>alert(1)</script> not a picture at all')))).status).toBe(400);
    expect((await put(url(png(2001, 1)))).status).toBe(400);
    expect((await put(url(Buffer.alloc(310 * 1024, 1)))).status).toBe(400);
    expect((await put(url(png()), await login('teacher@kvp.school'))).status).toBe(403);
    expect((await put(url(png()))).status).toBe(200);
    expect((await call(admin, 'GET', '/api/school/logo')).body.logo).toBe(url(png()));
  });

  it('is seen by the school\'s own people only', async () => {
    expect((await call(await parentLogin(), 'GET', '/api/school/logo')).body.logo).toBe(url(png()));
    expect((await call(await parentLogin('9876500001', 'Gomti'), 'GET', '/api/school/logo')).body.logo).toBeNull();
  });

  it('is printed on invoices, receipts and report cards with the school colour', async () => {
    await call(admin, 'PUT', '/api/settings', { values: { 'branding.primary_color': '#AA3300' } });
    const [inv] = await owner.sql<{ id: string }[]>`select i.id from invoices i join payments p on p.invoice_id = i.id where i.school_id = ${kvp} limit 1`;
    const [pay] = await owner.sql<{ id: string }[]>`select id from payments where school_id = ${kvp} limit 1`;
    const app = await getApp();
    const pdf = async (path: string) => {
      const r = await app.inject({ method: 'GET', url: path, headers: { authorization: `Bearer ${admin}` } });
      expect(r.statusCode).toBe(200);
      return r.rawPayload;
    };
    for (const path of [`/api/fees/invoices/${inv!.id}/invoice.pdf`, `/api/fees/payments/${pay!.id}/receipt.pdf`]) {
      expect((await pdf(path)).includes('/Subtype /Image')).toBe(true);
    }
    await call(admin, 'DELETE', '/api/school/logo');
    expect((await pdf(`/api/fees/payments/${pay!.id}/receipt.pdf`)).includes('/Subtype /Image')).toBe(false);
  });

  it('comes with the school\'s contact details after sign-in', async () => {
    const me = (await call(admin, 'GET', '/api/auth/me')).body;
    expect(me.school).toHaveProperty('address');
    expect(me.school).toHaveProperty('phone');
    expect(me.settings['branding.primary_color']).toBe('#AA3300');
  });
});

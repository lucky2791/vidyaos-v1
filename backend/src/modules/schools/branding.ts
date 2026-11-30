import { eq } from 'drizzle-orm';
import PDFDocument from 'pdfkit';
import type { Config } from '../../config.js';
import type { Db, Tx } from '../../core/db.js';
import { getObject, type Storage } from '../../core/storage.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { badRequest } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { schoolLogos, schools } from '../../db/schema.js';
import type { SchoolHead } from '../../core/pdfdesign.js';
import { getSetting } from '../settings/settings.service.js';

export const LOGO_MAX_BYTES = 300 * 1024;
const LOGO_MAX_SIDE = 2000;

/**
 * Accepts a PNG or JPEG picture sent as a data URL. The type is read from the file
 * itself (never trusted from the request), and the file must open in the PDF
 * library, since it is printed on documents. SVG is refused: it can carry scripts.
 */
export function readLogo(dataUrl: string): { mime: 'image/png' | 'image/jpeg'; data: Buffer } {
  const base64 = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl)?.[1];
  if (!base64) throw badRequest('Choose a PNG or JPEG picture.');
  const data = Buffer.from(base64, 'base64');
  if (data.length > LOGO_MAX_BYTES) throw badRequest('The picture is larger than 300 KB. Choose a smaller one.');
  const png = data.length > 24 && data.readUInt32BE(0) === 0x89504e47;
  const jpeg = data.length > 4 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (!png && !jpeg) throw badRequest('This file is not a PNG or JPEG picture.');
  // A small file can still unpack into a huge picture.
  if (png && (data.readUInt32BE(16) > LOGO_MAX_SIDE || data.readUInt32BE(20) > LOGO_MAX_SIDE)) throw badRequest('The picture is too large. Use at most 2000 × 2000 pixels.');
  try {
    const image = (new PDFDocument({ autoFirstPage: false }) as any).openImage(data) as { width: number; height: number };
    if (!image.width || !image.height || image.width > LOGO_MAX_SIDE || image.height > LOGO_MAX_SIDE) throw new Error('size');
  } catch {
    throw badRequest('This picture cannot be used. Save it again as a normal PNG or JPEG, at most 2000 × 2000 pixels.');
  }
  return { mime: png ? 'image/png' : 'image/jpeg', data };
}

export interface LogoRow { mime: string; storage: Storage; objectKey: string | null; data: Buffer | null }

export const logoRow = async (tx: Tx, schoolId: string) =>
  ((await orm(tx).select({ mime: schoolLogos.mime, storage: schoolLogos.storage, objectKey: schoolLogos.objectKey, data: schoolLogos.data })
    .from(schoolLogos).where(eq(schoolLogos.schoolId, schoolId)))[0] as LogoRow | undefined) ?? null;

// Outside pictures never change under one key, so they are fetched once.
const fetched = new Map<string, Buffer>();

/**
 * The bytes of a logo, wherever it is. Call it outside database transactions. A
 * storage problem gives null, so that a receipt still prints (with initials).
 */
export async function logoBytes(db: Db, config: Config, row: LogoRow | null): Promise<Buffer | null> {
  if (!row) return null;
  if (row.storage === 'db') return row.data;
  const id = `${row.storage}:${row.objectKey}`;
  const hit = fetched.get(id);
  if (hit) return hit;
  try {
    const data = await getObject(await runtimeConfig(db, config), row.storage, row.objectKey!);
    if (fetched.size > 500) fetched.clear();
    fetched.set(id, data);
    return data;
  } catch {
    return null;
  }
}

/** Everything a school's letterhead shows. Fill the logo with withLogo() after the transaction. */
export async function schoolHead(tx: Tx, schoolId: string): Promise<SchoolHead & { logoRow: LogoRow | null }> {
  const [s] = await orm(tx).select({
    name: schools.name, address: schools.address, city: schools.city, state: schools.state, phone: schools.phone, email: schools.email, board: schools.board,
  }).from(schools).where(eq(schools.id, schoolId));
  const city = [s!.city, s!.state].filter(Boolean).join(', ') || null;
  return { ...s!, city, brand: await getSetting(tx, schoolId, 'branding.primary_color'), logoRow: await logoRow(tx, schoolId) };
}

export async function withLogo(db: Db, config: Config, head: SchoolHead & { logoRow?: LogoRow | null }) {
  head.logo = await logoBytes(db, config, head.logoRow ?? null);
}

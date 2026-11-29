import PDFDocument from 'pdfkit';
import type { Tx } from '../../core/db.js';
import { badRequest } from '../../core/errors.js';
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

/** Everything a school's letterhead shows: name, contact details, colour and logo. */
export async function schoolHead(tx: Tx, schoolId: string): Promise<SchoolHead> {
  const [s] = await tx<{ name: string; address: string | null; city: string | null; state: string | null; phone: string | null; email: string | null; board: string | null }[]>`
    select name, address, city, state, phone, email, board from schools where id = ${schoolId}`;
  const [logo] = await tx<{ data: Buffer }[]>`select data from school_logos where school_id = ${schoolId}`;
  const city = [s!.city, s!.state].filter(Boolean).join(', ') || null;
  return { ...s!, city, brand: await getSetting(tx, schoolId, 'branding.primary_color'), logo: logo?.data ?? null };
}

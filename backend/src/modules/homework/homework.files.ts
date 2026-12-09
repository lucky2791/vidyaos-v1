import { inArray } from 'drizzle-orm';
import type { FastifyReply } from 'fastify';
import type { Config } from '../../config.js';
import type { Db, Tx } from '../../core/db.js';
import { AppError, badRequest } from '../../core/errors.js';
import { getObject, type Storage } from '../../core/storage.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { orm } from '../../core/orm.js';
import { homeworkFiles } from '../../db/schema.js';

export const MAX_FILES = 3;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export type FileMime = 'image/png' | 'image/jpeg' | 'application/pdf';

const EXT: Record<FileMime, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'application/pdf': 'pdf' };

/**
 * A picture (PNG, JPEG) or a PDF sent as a data URL. The kind is read from the file's own first bytes, never
 * from what the request says, so a renamed program or page cannot pass. SVG and HTML are refused: they carry scripts.
 */
export function readAttachment(name: string, dataUrl: string): { name: string; mime: FileMime; data: Buffer; ext: string } {
  const m = /^data:(?:image\/png|image\/jpeg|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!m) throw badRequest('Choose a PNG or JPEG picture, or a PDF.');
  const data = Buffer.from(m[1]!, 'base64');
  if (!data.length) throw badRequest('This file is empty.');
  if (data.length > MAX_FILE_BYTES) throw badRequest('The file is larger than 2 MB. Choose a smaller one.');
  const png = data.length > 8 && data.readUInt32BE(0) === 0x89504e47 && data.readUInt32BE(4) === 0x0d0a1a0a;
  const jpeg = data.length > 4 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  const pdf = data.length > 5 && data.subarray(0, 5).toString('latin1') === '%PDF-';
  const mime: FileMime | null = png ? 'image/png' : jpeg ? 'image/jpeg' : pdf ? 'application/pdf' : null;
  if (!mime) throw badRequest('This file is not a PNG, JPEG or PDF.');
  return { name: cleanName(name, EXT[mime]), mime, data, ext: EXT[mime] };
}

/** A name that is safe to show and to put in a download header. */
export function cleanName(raw: string, ext: string) {
  const base = raw.replace(/[\\/]+/g, ' ').replace(/[^\p{L}\p{M}\p{N} ._()-]+/gu, '').replace(/\s+/g, ' ').replace(/^[\s.]+/, '').trim();
  const stem = (base.replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'file').slice(0, 80);
  return `${stem}.${ext}`;
}

/** A note for the teacher when the due date is a Sunday or a holiday. The homework is still saved. */
export function dueNote(dueDate: string, holidays: { date: string; name: string }[]): string | null {
  const holiday = holidays.find((h) => h.date === dueDate);
  if (holiday) return `The due date is a holiday (${holiday.name}).`;
  return new Date(Date.parse(`${dueDate}T00:00:00Z`)).getUTCDay() === 0 ? 'The due date is a Sunday.' : null;
}

/** Files of each homework, newest last, without their contents. */
export async function filesOf(tx: Tx, ids: string[]) {
  const out = new Map<string, { id: string; name: string; mime: string; size: number }[]>();
  if (!ids.length) return out;
  const rows = await orm(tx).select({ id: homeworkFiles.id, homeworkId: homeworkFiles.homeworkId, name: homeworkFiles.name, mime: homeworkFiles.mime, size: homeworkFiles.sizeBytes })
    .from(homeworkFiles).where(inArray(homeworkFiles.homeworkId, ids)).orderBy(homeworkFiles.createdAt);
  for (const r of rows) (out.get(r.homeworkId) ?? out.set(r.homeworkId, []).get(r.homeworkId)!).push({ id: r.id, name: r.name, mime: r.mime, size: r.size });
  return out;
}


/** The bytes of a stored file, wherever the school keeps pictures. */
export async function fileBytes(db: Db, config: Config, f: { storage: string; objectKey: string | null; data: Buffer | null }): Promise<Buffer> {
  if (f.storage === 'db') return f.data!;
  try {
    return await getObject(await runtimeConfig(db, config), f.storage as Exclude<Storage, 'db'>, f.objectKey!);
  } catch {
    throw new AppError(502, 'STORAGE_FAILED', 'The file could not be read from storage. Try again in a moment.');
  }
}

/** Sends a file for viewing. nosniff and a fixed type stop a browser from treating it as a page. */
export function sendFile(reply: FastifyReply, f: { name: string; mime: string }, data: Buffer) {
  return reply.header('Content-Type', f.mime).header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'private, max-age=300')
    .header('Content-Disposition', `inline; filename="${f.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(f.name)}`).send(data);
}

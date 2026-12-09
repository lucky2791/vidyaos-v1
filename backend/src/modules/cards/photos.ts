import { inArray } from 'drizzle-orm';
import type { Config } from '../../config.js';
import type { Db, Tx } from '../../core/db.js';
import { badRequest } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { getObject, type Storage } from '../../core/storage.js';
import { personPhotos } from '../../db/schema.js';
import { runtimeConfig } from '../integrations/integrations.service.js';
import { readLogo } from '../schools/branding.js';

const MAX_BYTES = 150 * 1024;

/** A passport-style picture. The app makes it small before sending it. */
export function readPhoto(dataUrl: string) {
  const picture = readLogo(dataUrl); // PNG or JPEG, checked from the file itself
  if (picture.data.length > MAX_BYTES) throw badRequest('The photo is larger than 150 KB. Choose a smaller one.');
  return picture;
}

export interface PhotoRow { personId: string; mime: string; storage: Storage; objectKey: string | null; data: Buffer | null }

export async function photoRows(tx: Tx, kind: 'student' | 'staff', ids: string[]): Promise<PhotoRow[]> {
  if (!ids.length) return [];
  const column = kind === 'student' ? personPhotos.studentId : personPhotos.userId;
  return await orm(tx).select({ personId: column, mime: personPhotos.mime, storage: personPhotos.storage, objectKey: personPhotos.objectKey, data: personPhotos.data })
    .from(personPhotos).where(inArray(column, ids)) as PhotoRow[];
}

/**
 * The bytes of each photograph, wherever it is. Call it outside database transactions. One that
 * cannot be fetched is left out, so the other cards still print.
 */
export async function photoBytes(db: Db, config: Config, rows: PhotoRow[]): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  const outside = rows.filter((r) => r.storage !== 'db');
  for (const r of rows) if (r.storage === 'db' && r.data) out.set(r.personId, r.data);
  if (!outside.length) return out;
  const rc = await runtimeConfig(db, config);
  for (let i = 0; i < outside.length; i += 8) {
    await Promise.all(outside.slice(i, i + 8).map(async (r) => {
      try { out.set(r.personId, await getObject(rc, r.storage as Exclude<Storage, 'db'>, r.objectKey!)); } catch { /* an empty box */ }
    }));
  }
  return out;
}

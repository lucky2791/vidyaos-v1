import type { Tx } from './db.js';
import { notFound } from './errors.js';

/**
 * Foreign keys skip row-level security, so an id sent by a client must be looked up
 * inside the school's transaction before it is stored. A row of another school is
 * invisible there and is reported as not found.
 */
export async function assertOwned(tx: Tx, table: 'classes' | 'sections' | 'fee_heads' | 'students', ids: (string | null | undefined)[], label: string) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return;
  const found = await tx`select id from ${tx(table)} where id in ${tx(wanted)}`;
  if (found.length !== wanted.length) throw notFound(label);
}

/** A member of this school's staff (not a parent). */
export async function assertStaff(tx: Tx, userId: string | null | undefined, label = 'Staff member') {
  if (!userId) return;
  const [ok] = await tx`select 1 from users u join roles r on r.id = u.role_id
    where u.id = ${userId} and u.school_id = app_school_id() and r.key <> 'parent'`;
  if (!ok) throw notFound(label);
}

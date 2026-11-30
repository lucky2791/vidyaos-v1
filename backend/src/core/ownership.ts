import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { roles, users, type classes, type feeHeads, type sections, type students } from '../db/schema.js';
import type { Tx } from './db.js';
import { notFound } from './errors.js';
import { orm } from './orm.js';

/**
 * Foreign keys skip row-level security, so an id sent by a client must be looked up
 * inside the school's transaction before it is stored. A row of another school is
 * invisible there and is reported as not found.
 */
export async function assertOwned(tx: Tx, table: typeof classes | typeof sections | typeof feeHeads | typeof students, ids: (string | null | undefined)[], label: string) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return;
  const found = await orm(tx).select({ id: table.id }).from(table).where(inArray(table.id, wanted));
  if (found.length !== wanted.length) throw notFound(label);
}

/** A member of this school's staff (not a parent). */
export async function assertStaff(tx: Tx, userId: string | null | undefined, label = 'Staff member') {
  if (!userId) return;
  const [ok] = await orm(tx).select({ id: users.id }).from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.id, userId), eq(users.schoolId, sql`app_school_id()`), ne(roles.key, 'parent')));
  if (!ok) throw notFound(label);
}

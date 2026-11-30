import { and, eq, inArray, isNotNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import type { AuthContext } from '../../core/context.js';
import { orm } from '../../core/orm.js';
import { circulars, guardians, roles, sections, students, users } from '../../db/schema.js';

/** Condition over circulars: which ones the caller may see (undefined = all). */
export function visibleTo(tx: Tx, a: AuthContext): SQL | undefined {
  if (a.permissions.has('circulars.write')) return undefined;
  if (a.isParent) {
    const myChildren = (belongs: SQL) => sql`exists ${orm(tx).select({ one: sql`1` }).from(guardians)
      .innerJoin(students, eq(students.id, guardians.studentId))
      .where(and(eq(guardians.userId, a.userId), belongs))}`;
    // A section's notice goes only to the parents of that section.
    return or(
      inArray(circulars.audience, ['all', 'parents']),
      and(eq(circulars.audience, 'classes'), myChildren(sql`${students.classId} = any(${circulars.classIds})`)),
      and(eq(circulars.audience, 'sections'), myChildren(sql`${students.sectionId} = any(${circulars.sectionIds})`)),
    );
  }
  return or(inArray(circulars.audience, ['all', 'staff', 'classes']), eq(circulars.createdBy, a.userId));
}

/** User ids a circular is addressed to (for notifications and read stats). */
export async function audienceUserIds(tx: Tx, c: { audience: string; classIds: string[]; sectionIds?: string[] }): Promise<string[]> {
  const q = orm(tx);
  const parents = (where?: SQL) => q.selectDistinct({ id: guardians.userId }).from(guardians)
    .innerJoin(students, eq(students.id, guardians.studentId)).where(and(eq(students.status, 'active'), where));
  const staff = () => q.select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(ne(roles.key, 'parent'), eq(users.status, 'active')));
  const teachersOf = async (classIds: string[]) => {
    const rows = await q.selectDistinct({ id: sections.classTeacherId }).from(sections)
      .where(and(inArray(sections.classId, classIds), isNotNull(sections.classTeacherId)));
    return rows.map((r) => ({ id: r.id! }));
  };

  let rows: { id: string }[] = [];
  if (c.audience === 'all') rows = [...(await parents()), ...(await staff())];
  if (c.audience === 'parents') rows = await parents();
  if (c.audience === 'staff') rows = await staff();
  if (c.audience === 'classes') rows = [...(await parents(inArray(students.classId, c.classIds))), ...(await teachersOf(c.classIds))];
  if (c.audience === 'sections' && c.sectionIds?.length) rows = await parents(inArray(students.sectionId, c.sectionIds));
  return [...new Set(rows.map((r) => r.id))];
}

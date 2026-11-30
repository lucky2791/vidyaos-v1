import type { Tx } from '../../core/db.js';
import type { AuthContext } from '../../core/context.js';

/** SQL condition: which circulars (alias c) the caller may see. */
export function visibleTo(tx: Tx, a: AuthContext) {
  if (a.permissions.has('circulars.write')) return tx`true`;
  if (a.isParent) {
    // A section's notice goes only to the parents of that section.
    return tx`(c.audience in ('all', 'parents') or (c.audience = 'classes' and exists (
      select 1 from guardians g join students st on st.id = g.student_id
      where g.user_id = ${a.userId} and st.class_id = any(c.class_ids)))
      or (c.audience = 'sections' and exists (
      select 1 from guardians g join students st on st.id = g.student_id
      where g.user_id = ${a.userId} and st.section_id = any(c.section_ids))))`;
  }
  return tx`(c.audience in ('all', 'staff', 'classes') or c.created_by = ${a.userId})`;
}

/** User ids a circular is addressed to (for notifications and read stats). */
export async function audienceUserIds(tx: Tx, c: { audience: string; classIds: string[]; sectionIds?: string[] }): Promise<string[]> {
  const parents = (classIds: string[] | null) => tx<{ id: string }[]>`
    select distinct g.user_id as id from guardians g join students st on st.id = g.student_id
    where st.status = 'active' ${classIds ? tx`and st.class_id in ${tx(classIds)}` : tx``}`;
  const staff = () => tx<{ id: string }[]>`
    select u.id from users u join roles r on r.id = u.role_id where r.key <> 'parent' and u.status = 'active'`;
  const teachersOf = (classIds: string[]) => tx<{ id: string }[]>`
    select distinct class_teacher_id as id from sections where class_id in ${tx(classIds)} and class_teacher_id is not null`;

  let rows: { id: string }[] = [];
  if (c.audience === 'all') rows = [...(await parents(null)), ...(await staff())];
  if (c.audience === 'parents') rows = await parents(null);
  if (c.audience === 'staff') rows = await staff();
  if (c.audience === 'classes') rows = [...(await parents(c.classIds)), ...(await teachersOf(c.classIds))];
  if (c.audience === 'sections' && c.sectionIds?.length) {
    rows = await tx<{ id: string }[]>`select distinct g.user_id as id from guardians g join students st on st.id = g.student_id
      where st.status = 'active' and st.section_id in ${tx(c.sectionIds)}`;
  }
  return [...new Set(rows.map((r) => r.id))];
}

import type { AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';

/**
 * Which students a person may see, and how much about them.
 *
 * A teacher sees the sections they are class teacher of or have a period in.
 * Parents' phone, email and the home address go to the class teacher only.
 * Anyone whose work covers the whole school (office, accounts, principal) sees
 * every student. Fee figures need the fees permission, whoever is asking.
 */
const SCHOOL_WIDE = ['students.write', 'students.export', 'attendance.mark_any', 'fees.read', 'reports.read'];
const TEACHING = ['attendance.mark', 'marks.enter', 'homework.write'];

export const teachesOnly = (a: AuthContext) =>
  !SCHOOL_WIDE.some((p) => a.permissions.has(p)) && TEACHING.some((p) => a.permissions.has(p));

/** SQL condition on a section (alias given) for the sections the caller may see. */
export const visibleSections = (tx: Tx, a: AuthContext, section: 'se.id' | 'a.section_id' = 'se.id') =>
  teachesOnly(a)
    ? tx`${tx.unsafe(section)} in (
        select id from sections where class_teacher_id = ${a.userId}
        union select section_id from timetable_entries where teacher_id = ${a.userId}
        union select section_id from substitutions where teacher_id = ${a.userId}
          -- Today by the school's clock, not the server's.
          and on_date = (now() at time zone coalesce((select value #>> '{}' from settings where key = 'school.timezone'), 'Asia/Kolkata'))::date)`
    : tx`true`;

const FEE_KEYS = ['duePaise', 'overduePaise', 'invoices'] as const;

/** Takes out of a student row what this person may not see. The row must carry classTeacherId. */
export function forViewer<T extends Record<string, any>>(a: AuthContext, row: T): T {
  const out: Record<string, any> = { ...row };
  if (!a.permissions.has('fees.read')) for (const k of FEE_KEYS) delete out[k];
  if (teachesOnly(a) && row.classTeacherId !== a.userId) {
    out.guardianPhone = null;
    out.address = null;
    if (Array.isArray(out.guardians)) out.guardians = out.guardians.map((g: Record<string, any>) => ({ ...g, phone: null, email: null }));
  }
  delete out.classTeacherId;
  return out as T;
}

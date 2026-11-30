import type { AuthContext } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { union, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { orm } from '../../core/orm.js';
import { sections, settings, substitutions, timetableEntries } from '../../db/schema.js';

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

/** Condition on a column holding a section id: the sections the caller may see (undefined = all). */
export function visibleSections(tx: Tx, a: AuthContext, section: AnyPgColumn = sections.id) {
  if (!teachesOnly(a)) return undefined;
  const q = orm(tx);
  // Today by the school's clock, not the server's.
  const zone = q.select({ value: sql`${settings.value} #>> '{}'` }).from(settings).where(eq(settings.key, 'school.timezone'));
  const today = sql`(now() at time zone coalesce(${zone}, 'Asia/Kolkata'))::date`;
  return inArray(section, union(
    q.select({ id: sections.id }).from(sections).where(eq(sections.classTeacherId, a.userId)),
    q.select({ id: timetableEntries.sectionId }).from(timetableEntries).where(eq(timetableEntries.teacherId, a.userId)),
    q.select({ id: substitutions.sectionId }).from(substitutions).where(and(eq(substitutions.teacherId, a.userId), eq(substitutions.onDate, today))),
  ));
}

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

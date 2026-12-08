import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { addDays, enqueue, todayIn } from '../../core/util.js';
import { attendance, biometricIds, biometricPunches, holidays, staffAttendance, students, users } from '../../db/schema.js';
import { getSettings } from '../settings/settings.service.js';

/** A machine that was offline sends its backlog later; older punches than this are only recorded. */
export const BACKLOG_DAYS = 30;

export interface Punch { pin: string; date: string; time: string }

/**
 * The attendance lines a machine sends: `userId <tab> 2026-12-09 07:58:12 <tab> ...`.
 * Anything that is not such a line is skipped.
 */
export function parseAttLog(body: string): Punch[] {
  const out: Punch[] = [];
  for (const line of body.split('\n')) {
    const [pin, stamp] = line.split('\t');
    const m = /^(\d{4}-\d{2}-\d{2}) ((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)$/.exec(stamp?.trim() ?? '');
    if (!m || !/^[A-Za-z0-9]{1,24}$/.test(pin?.trim() ?? '')) continue;
    // Reject days that do not exist, such as 31 February.
    const day = new Date(`${m[1]}T00:00:00Z`);
    if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== m[1]) continue;
    out.push({ pin: pin!.trim(), date: m[1]!, time: m[2]! });
  }
  return out;
}

/** Marks attendance for one punch. A mark that is already there, by a person or a machine, stays. */
export async function applyPunch(tx: Tx, schoolId: string, punchId: string, p: Punch) {
  const q = orm(tx);
  const result = await decide();
  await q.update(biometricPunches).set({ result }).where(eq(biometricPunches.id, punchId));
  return result;

  async function decide(): Promise<'unknown' | 'marked' | 'already' | 'holiday' | 'inactive' | 'old'> {
    const [link] = await q.select({ studentId: biometricIds.studentId, userId: biometricIds.userId }).from(biometricIds)
      .where(eq(biometricIds.pin, p.pin));
    if (!link) return 'unknown';
    const s = await getSettings(tx, schoolId, ['school.timezone', 'biometric.late_after', 'biometric.staff_late_after', 'biometric.notify_parent_on_arrival']);
    const today = todayIn(s['school.timezone']);
    // A date in the future means the machine's clock is wrong.
    if (p.date > today || p.date < addDays(today, -BACKLOG_DAYS)) return 'old';
    if ((await q.$count(holidays, eq(holidays.date, p.date))) > 0) return 'holiday';
    const clock = p.time.slice(0, 5);

    if (link.studentId) {
      const [st] = await q.select({ sectionId: students.sectionId }).from(students)
        .where(and(eq(students.id, link.studentId), eq(students.status, 'active')));
      if (!st) return 'inactive';
      const after = String(s['biometric.late_after']);
      const [made] = await q.insert(attendance).values({
        schoolId, studentId: link.studentId, sectionId: st.sectionId, date: p.date,
        status: after && clock > after ? 'L' : 'P', remark: `Machine ${clock}`, markedBy: null, clientOpId: `machine:${punchId}`,
      }).onConflictDoNothing({ target: [attendance.studentId, attendance.date] }).returning({ id: attendance.id });
      if (!made) return 'already';
      if (p.date === today && s['biometric.notify_parent_on_arrival']) {
        await enqueue(tx, schoolId, 'attendance.arrived', { studentId: link.studentId, time: clock });
      }
      return 'marked';
    }

    const [staff] = await q.select({ id: users.id }).from(users).where(and(eq(users.id, link.userId!), inArray(users.status, ['active'])));
    if (!staff) return 'inactive';
    const after = String(s['biometric.staff_late_after']);
    const [made] = await q.insert(staffAttendance).values({ schoolId, userId: staff.id, date: p.date, status: after && clock > after ? 'L' : 'P', markedBy: null })
      .onConflictDoNothing({ target: [staffAttendance.userId, staffAttendance.date] }).returning({ userId: staffAttendance.userId });
    return made ? 'marked' : 'already';
  }
}

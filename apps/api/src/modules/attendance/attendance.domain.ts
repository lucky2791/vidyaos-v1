import { daysBetween } from '../../core/util.js';

export type AttendanceStatus = 'P' | 'A' | 'L' | 'H';

/** Teachers may edit today and the last `windowDays` days; mark_any may edit any past day. Nobody marks the future. */
export function editRule(date: string, today: string, windowDays: number, canMarkAny: boolean): { ok: boolean; reason?: string } {
  const age = daysBetween(date, today);
  if (age < 0) return { ok: false, reason: 'Attendance cannot be marked for a future date.' };
  if (!canMarkAny && age > windowDays) {
    return { ok: false, reason: `Attendance older than ${windowDays} day(s) can only be changed by the principal or admin.` };
  }
  return { ok: true };
}

/** Attendance % with the school's rule for "late". Half-day counts as 0.5. */
export function attendancePercent(c: { present: number; late: number; halfDay: number; days: number }, lateAsPresent: boolean) {
  if (!c.days) return null;
  const attended = c.present + c.halfDay * 0.5 + (lateAsPresent ? c.late : c.late * 0.5);
  return Math.round((attended / c.days) * 1000) / 10;
}

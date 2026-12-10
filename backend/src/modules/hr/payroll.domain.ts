/** Pure salary rules. Money is in paise. A month's pay is counted as 30 days, whatever its length. */
export interface Line { name: string; amountPaise: number }
export interface DayMark { date: string; status: string }
export interface Counts { present: number; absent: number; halfDay: number; late: number; leave: number }

export const total = (lines: Line[]) => lines.reduce((t, l) => t + l.amountPaise, 0);

/**
 * What the month's attendance means for pay. A day inside an approved leave costs nothing.
 * A day nobody marked costs nothing either: the school must say someone was away.
 */
export function countDays(marks: DayMark[], leaves: { fromDate: string; toDate: string }[]): Counts {
  const c: Counts = { present: 0, absent: 0, halfDay: 0, late: 0, leave: 0 };
  for (const m of marks) {
    const onLeave = leaves.some((l) => m.date >= l.fromDate && m.date <= l.toDate);
    if ((m.status === 'A' || m.status === 'H') && onLeave) c.leave++;
    else if (m.status === 'A') c.absent++;
    else if (m.status === 'H') c.halfDay++;
    else if (m.status === 'L') c.late++;
    else c.present++;
  }
  return c;
}

export interface PayInput { earnings: Line[]; deductions: Line[]; claimsPaise: number; adjustmentPaise: number; counts: Counts; latesPerDay: number }

export function payFor(p: PayInput) {
  const grossPaise = total(p.earnings);
  const lates = p.latesPerDay > 0 ? Math.floor(p.counts.late / p.latesPerDay) : 0;
  const lopDays = Math.min(30, p.counts.absent + p.counts.halfDay * 0.5 + lates);
  // Rounded to a whole rupee.
  const lopPaise = Math.round((grossPaise * lopDays) / 30 / 100) * 100;
  const netPaise = Math.max(0, grossPaise - lopPaise - total(p.deductions) + p.claimsPaise + p.adjustmentPaise);
  return { grossPaise, lopDays, lopPaise, netPaise };
}

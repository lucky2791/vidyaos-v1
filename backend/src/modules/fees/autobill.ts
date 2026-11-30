import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { AppError } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { academicYears, outbox } from '../../db/schema.js';
import { addDays, audit } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { headsDueInMonth } from './fees.domain.js';
import { generateInvoices } from './fees.service.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Makes this month's bills once, on or after the day the school chose. One-time
 * fees are left out: they would be charged again every time.
 */
export async function autoBill(tx: Tx, schoolId: string, today: string) {
  const s = await getSettings(tx, schoolId, ['fees.auto_bill_day', 'fees.auto_bill_due_days']);
  const day = s['fees.auto_bill_day'];
  if (!day || Number(today.slice(8)) < day) return null;
  const month = today.slice(0, 7);
  const q = orm(tx);
  const [done] = await q.select({ id: outbox.id }).from(outbox)
    .where(and(eq(outbox.schoolId, schoolId), eq(outbox.kind, 'fees.autobill'), sql`${outbox.payload}->>'month' = ${month}`));
  if (done) return null;
  const [year] = await q.select({ startsOn: academicYears.startsOn, endsOn: academicYears.endsOn }).from(academicYears).where(eq(academicYears.isCurrent, true));
  // Nothing is billed outside the current academic year.
  if (!year || today < year.startsOn || today > year.endsOn) return null;
  const m = Number(today.slice(5, 7));
  const startMonth = Number(year.startsOn.slice(5, 7));
  const frequencies = (['monthly', 'quarterly', 'annual'] as const).filter((f) => headsDueInMonth(f, m, startMonth));

  let result: { created: number; skipped: number };
  try {
    result = await generateInvoices(tx, schoolId, { periodLabel: `${MONTHS[m - 1]} ${today.slice(0, 4)}`, issueDate: today, dueDate: addDays(today, s['fees.auto_bill_due_days']), frequencies });
  } catch (err) {
    // A school with no amounts yet is not an error; it is tried again tomorrow.
    if (err instanceof AppError) return null;
    throw err;
  }
  await q.insert(outbox).values({ schoolId, kind: 'fees.autobill', payload: { month, ...result }, status: 'done', doneAt: sql`now()` });
  if (result.created) await audit(tx, null, { schoolId, userId: null, action: 'invoices.generated', entity: 'invoice', meta: { month, automatic: true, ...result } });
  return result;
}

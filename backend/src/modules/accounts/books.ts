import { sql } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { report } from '../../core/orm.js';

export interface BookRow {
  date: string;
  type: 'Fee receipt' | 'Receipt reversed' | 'Other income' | 'Expense';
  voucherNo: string;
  ledger: string;
  party: string;
  method: string;
  reference: string;
  narration: string;
  inPaise: number;
  outPaise: number;
  by: string;
}

/**
 * Every movement of money between two dates, in the school's time zone. A payment
 * taken back later stays on the day it was received and shows again, going out,
 * on the day it was reversed, so a closed day never changes.
 */
export function dayBook(tx: Tx, from: string, to: string, tz: string) {
  return report<BookRow>(tx, sql`
    with receipts as (
      select receipt_no, amount_paise, method, reference, received_by, paid_at, student_id, invoice_id from payments
      union all
      select receipt_no, amount_paise, method, reference, received_by, paid_at, student_id, invoice_id from payment_reversals
    )
    select * from (
      select (p.paid_at at time zone ${tz})::date as date, 'Fee receipt' as type, p.receipt_no as voucher_no, 'Student fees' as ledger,
        trim(st.first_name || ' ' || st.last_name) || ' (' || st.admission_no || ')' as party, p.method, coalesce(p.reference, '') as reference,
        i.number || ' · ' || i.period_label as narration, p.amount_paise as in_paise, 0::bigint as out_paise, coalesce(u.name, 'Online') as by, p.paid_at as at
      from receipts p join students st on st.id = p.student_id join invoices i on i.id = p.invoice_id left join users u on u.id = p.received_by
      where (p.paid_at at time zone ${tz})::date between ${from} and ${to}
      union all
      select r.reversed_on, 'Receipt reversed', r.receipt_no, 'Student fees',
        trim(st.first_name || ' ' || st.last_name) || ' (' || st.admission_no || ')', coalesce(r.refund_method, r.method), coalesce(r.refund_reference, ''),
        r.kind || ': ' || r.reason, 0, r.amount_paise, coalesce(u.name, ''), r.created_at
      from payment_reversals r join students st on st.id = r.student_id left join users u on u.id = r.reversed_by
      where r.reversed_on between ${from} and ${to}
      union all
      select e.entry_date, case e.kind when 'income' then 'Other income' else 'Expense' end, e.voucher_no, e.category, e.party, e.method,
        coalesce(e.reference, ''), coalesce(e.note, ''), case e.kind when 'income' then e.amount_paise else 0 end,
        case e.kind when 'expense' then e.amount_paise else 0 end, coalesce(u.name, ''), e.created_at
      from account_entries e left join users u on u.id = e.created_by
      where e.cancelled_at is null and e.entry_date between ${from} and ${to}
    ) b order by date, at, voucher_no`);
}

/** Totals of the same movements, for the summaries above a day book or a statement. */
export function totalsOf(rows: BookRow[]) {
  const sum = (key: (r: BookRow) => string) => {
    const map = new Map<string, { name: string; count: number; inPaise: number; outPaise: number }>();
    for (const r of rows) {
      const name = key(r);
      const t = map.get(name) ?? { name, count: 0, inPaise: 0, outPaise: 0 };
      t.count += 1; t.inPaise += r.inPaise; t.outPaise += r.outPaise;
      map.set(name, t);
    }
    return [...map.values()].sort((a, b) => b.inPaise + b.outPaise - (a.inPaise + a.outPaise));
  };
  const inPaise = rows.reduce((t, r) => t + r.inPaise, 0);
  const outPaise = rows.reduce((t, r) => t + r.outPaise, 0);
  return {
    total: { inPaise, outPaise, netPaise: inPaise - outPaise },
    byMethod: sum((r) => r.method),
    byPerson: sum((r) => r.by || 'Online'),
    byLedger: sum((r) => r.ledger),
    byMonth: sum((r) => r.date.slice(0, 7)).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

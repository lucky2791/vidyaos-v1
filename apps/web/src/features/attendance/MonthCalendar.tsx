import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/ui';
import { STATUS_LABEL, todayLocal } from '@/lib/format';

export function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const monthTitle = (month: string) => new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

/** Month grid coloured by attendance status, with holidays hatched. */
export function MonthCalendar({ month, days, holidays, onMonth }: {
  month: string; days: { date: string; status: string; remark?: string | null }[]; holidays: { date: string; name: string }[]; onMonth: (m: string) => void;
}) {
  const first = new Date(`${month}-01T00:00:00`);
  const lead = (first.getDay() + 6) % 7; // Monday first
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const byDate = new Map(days.map((d) => [d.date, d]));
  const hol = new Map(holidays.map((h) => [h.date, h.name]));
  const today = todayLocal();
  const current = today.slice(0, 7);
  return (
    <div className="col gap-12">
      <div className="row between">
        <Button variant="ghost" size="sm" iconOnly aria-label="Previous month" icon={<ChevronLeft />} onClick={() => onMonth(shiftMonth(month, -1))} />
        <div className="bold">{monthTitle(month)}</div>
        <Button variant="ghost" size="sm" iconOnly aria-label="Next month" icon={<ChevronRight />} disabled={month >= current} onClick={() => onMonth(shiftMonth(month, 1))} />
      </div>
      <div className="cal" role="grid" aria-label={`Attendance for ${monthTitle(month)}`}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div key={i} className="dow">{d}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={`e${i}`} className="d empty" />)}
        {Array.from({ length: count }, (_, i) => {
          const date = `${month}-${String(i + 1).padStart(2, '0')}`;
          const rec = byDate.get(date);
          const h = hol.get(date);
          const cls = ['d', rec?.status, !rec && h ? 'hol' : '', date === today ? 'today' : ''].filter(Boolean).join(' ');
          const title = rec ? `${STATUS_LABEL[rec.status]}${rec.remark ? ` · ${rec.remark}` : ''}` : h ? `Holiday · ${h}` : undefined;
          return <div key={date} className={cls} title={title} aria-label={`${date}${title ? `: ${title}` : ''}`}>{i + 1}</div>;
        })}
      </div>
      <div className="legend">
        <span><i style={{ background: 'var(--ok-bg)', border: '1px solid var(--ok)' }} />Present</span>
        <span><i style={{ background: 'var(--bad)' }} />Absent</span>
        <span><i style={{ background: 'var(--warn-bg)', border: '1px solid var(--warn)' }} />Late</span>
        <span><i style={{ background: 'var(--info-bg)', border: '1px solid var(--info)' }} />Half day</span>
        <span><i style={{ background: 'var(--surface-3)' }} />Holiday</span>
      </div>
    </div>
  );
}

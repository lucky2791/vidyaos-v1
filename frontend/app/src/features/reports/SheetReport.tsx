import { Download, Printer } from 'lucide-react';
import { download, openPdf } from '@/lib/api';
import { useApi } from '@/lib/query';
import { todayLocal } from '@/lib/format';
import { Button, Card, Empty, ErrorState, Input, Select, SkeletonList, Stat, useToast } from '@/ui';
import { SectionSelect } from '../shared';

/** The four printed reports all arrive as a title, a few totals and tables. */
interface SheetData {
  summary: { label: string; value: string }[];
  tables: { title?: string; columns: { key: string; label: string; align?: 'right' | 'center' }[]; rows: Record<string, string | number>[]; footer?: Record<string, string | number> }[];
  note?: string;
}

export type SheetKind = 'register' | 'results' | 'strength' | 'staff-attendance';
type FP = { f: Record<string, string>; setF: (p: Record<string, string>) => void };

export default function SheetReport({ kind, f, setF }: FP & { kind: SheetKind }) {
  const toast = useToast();
  const month = f.month || todayLocal().slice(0, 7);
  const exams = useApi<{ id: string; name: string }[]>(['exams'], kind === 'results' ? '/exams' : null);
  const examId = f.examId || exams.data?.[0]?.id || '';

  const params: Record<string, string> = kind === 'register' ? { sectionId: f.sectionId ?? '', month }
    : kind === 'results' ? { examId, sectionId: f.sectionId ?? '' }
    : kind === 'staff-attendance' ? { month } : {};
  const ready = Object.values(params).every(Boolean);
  const q = useApi<SheetData>(['report-sheet', kind, params], ready ? `/reports/${kind}` : null, params);
  const d = q.data;
  const print = () => openPdf(`/reports/${kind}?${new URLSearchParams({ ...params, format: 'pdf' })}`).catch(toast.error);
  const csv = () => download(`/reports/${kind}`, { ...params, format: 'csv' }).then(() => toast.ok('Report downloaded'), toast.error);

  return (
    <>
      <div className="row-wrap">
        {kind === 'results' && (
          <Select aria-label="Exam" value={examId} onChange={(e) => setF({ examId: e.target.value })} style={{ width: 220 }}>
            {!exams.data?.length && <option value="">No exams yet</option>}
            {exams.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
        )}
        {(kind === 'register' || kind === 'results') && <div style={{ width: 190 }}><SectionSelect all="Pick a section" value={f.sectionId ?? ''} onChange={(v) => setF({ sectionId: v })} /></div>}
        {(kind === 'register' || kind === 'staff-attendance') && <Input type="month" aria-label="Month" value={month} onChange={(e) => setF({ month: e.target.value })} style={{ width: 180 }} />}
        <div className="grow" />
        <Button icon={<Printer />} disabled={!d} onClick={print}>Print (PDF)</Button>
        <Button icon={<Download />} disabled={!d} onClick={csv}>Export CSV</Button>
      </div>
      {!ready ? <Card><Empty title={kind === 'results' ? 'Pick an exam and a section' : 'Pick a section'} /></Card>
        : q.error ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
        : !d ? <Card><SkeletonList /></Card> : (
          <>
            <div className="grid grid-3">{d.summary.map((s) => <Stat key={s.label} label={s.label} value={s.value} />)}</div>
            {d.tables.map((t, i) => (
              <Card key={t.title ?? i} title={t.title} pad={false}>
                {t.rows.length === 0 ? <Empty title="Nothing to show" /> : (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="table" style={{ whiteSpace: 'nowrap' }}>
                      <thead><tr>{t.columns.map((c) => <th key={c.key} style={{ textAlign: c.align ?? 'left' }}>{c.label}</th>)}</tr></thead>
                      <tbody>
                        {[...t.rows, ...(t.footer ? [t.footer] : [])].map((r, n) => (
                          <tr key={n} className={t.footer && n === t.rows.length ? 'bold' : undefined}>
                            {t.columns.map((c) => <td key={c.key} style={{ textAlign: c.align ?? 'left' }}>{r[c.key]}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            ))}
            {d.note && <div className="small muted">{d.note}</div>}
          </>
        )}
    </>
  );
}

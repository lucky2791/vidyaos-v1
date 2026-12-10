import { Link } from 'react-router-dom';
import { Download, Phone } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { download } from '@/lib/api';
import { useIsMobile, useSearchState } from '@/lib/hooks';
import { fmtDate, fullName, inr, inrShort, METHOD_LABEL, pct, todayLocal } from '@/lib/format';
import { Badge, Button, Card, Empty, ErrorState, Input, SkeletonList, Stat, Tabs, useToast } from '@/ui';
import { BarChart, Donut } from '@/ui/charts';
import { Page } from '@/layout/Shell';
import { DataTable } from '@/ui/DataTable';
import { ClassSelect, SectionSelect } from '../shared';
import SheetReport, { type SheetKind } from './SheetReport';

type Tab = 'attendance' | 'collection' | 'defaulters' | SheetKind;

export default function ReportsPage() {
  const { can } = useAuth();
  const [f, setF] = useSearchState({ tab: 'attendance', from: '', to: '', classId: '', sectionId: '', month: '', examId: '' });
  const tabs: { value: Tab; label: string }[] = [{ value: 'attendance', label: 'Attendance' }, { value: 'register', label: 'Monthly register' }];
  if (can('reports.read') || can('exams.manage')) tabs.push({ value: 'results', label: 'Exam results' });
  if (can('reports.read')) tabs.push({ value: 'strength', label: 'Student strength' });
  if (can('hr.manage')) tabs.push({ value: 'staff-attendance', label: 'Staff attendance' });
  if (can('reports.read')) tabs.push({ value: 'collection', label: 'Fee collection' }, { value: 'defaulters', label: 'Fee defaulters' });
  const tab = (tabs.find((t) => t.value === f.tab)?.value ?? 'attendance') as Tab;
  return (
    <Page title="Reports" sub="Filter, review, print and export">
      <div className="stack">
        <Tabs value={tab} onChange={(v) => setF({ tab: v })} items={tabs} />
        {tab === 'attendance' && <AttendanceReport f={f} setF={setF} />}
        {tab === 'collection' && <CollectionReport f={f} setF={setF} />}
        {tab === 'defaulters' && <DefaultersReport f={f} setF={setF} />}
        {(tab === 'register' || tab === 'results' || tab === 'strength' || tab === 'staff-attendance') && <SheetReport key={tab} kind={tab} f={f} setF={setF} />}
      </div>
    </Page>
  );
}

type FP = { f: Record<string, string>; setF: (p: Record<string, string>) => void };

function useExport() {
  const toast = useToast();
  return (path: string, query: Record<string, string>) => download(path, { ...query, format: 'csv' }).then(() => toast.ok('Report downloaded'), toast.error);
}

function AttendanceReport({ f, setF }: FP) {
  const mobile = useIsMobile();
  const exp = useExport();
  const params = { from: f.from, to: f.to, classId: f.classId, sectionId: f.sectionId };
  const q = useApi<any>(['report-att', params], '/reports/attendance', params, { keep: true });
  const d = q.data;
  return (
    <>
      <div className="row-wrap">
        <Input type="date" aria-label="From" value={f.from || d?.from || ''} onChange={(e) => setF({ from: e.target.value })} style={{ width: 170 }} />
        <Input type="date" aria-label="To" value={f.to || d?.to || ''} max={todayLocal()} onChange={(e) => setF({ to: e.target.value })} style={{ width: 170 }} />
        <div style={{ width: 170 }}><ClassSelect value={f.classId} onChange={(v) => setF({ classId: v, sectionId: '' })} /></div>
        <div style={{ width: 170 }}><SectionSelect value={f.sectionId} classId={f.classId || undefined} onChange={(v) => setF({ sectionId: v })} /></div>
        <div className="grow" />
        <Button icon={<Download />} onClick={() => exp('/reports/attendance', params)}>Export CSV</Button>
      </div>
      {d && (
        <div className="grid grid-3">
          <Stat label="Students" value={d.summary.students} sub={`${fmtDate(d.from)} – ${fmtDate(d.to)}`} />
          <Stat label="Average attendance" value={pct(d.summary.averagePercent)}
            sub={d.summary.markedDays === undefined ? undefined : `Marked: ${d.summary.markedStudents} of ${d.summary.students} students, ${d.summary.markedDays} ${d.summary.markedDays === 1 ? 'day' : 'days'}`} />
          <Stat label={`Below ${d.threshold}%`} value={<span style={{ color: d.summary.low ? 'var(--bad)' : undefined }}>{d.summary.low}</span>} sub="Need follow-up with parents" />
        </div>
      )}
      <Card pad={false}>
        {q.error && !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d ? <SkeletonList /> : d.items.length === 0 ? <Empty title="No students" /> : mobile ? (
          <div>{d.items.map((r: any) => (
            <Link key={r.id} to={`/students/${r.id}`} className="m-item">
              <div className="grow"><div className="t">{fullName(r)}</div><div className="s">{r.className}-{r.sectionName} · {r.present}P {r.absent}A {r.late}L of {r.days}</div></div>
              <Badge tone={r.low ? 'bad' : 'ok'}>{pct(r.percent)}</Badge>
            </Link>
          ))}</div>
        ) : (
          <DataTable
            id="report-attendance" title="Attendance report" rows={d.items as any[]} rowKey={(r) => r.id}
            exportable={{ fileName: 'attendance-report' }}
            columns={[
              { key: 'student', header: 'Student', required: true, sortBy: (r) => fullName(r), value: (r) => fullName(r), cell: (r) => <><Link to={`/students/${r.id}`} className="bold">{fullName(r)}</Link> <span className="tiny muted mono">{r.admissionNo}</span></> },
              { key: 'class', header: 'Class', sortBy: (r) => `${r.className}-${r.sectionName}`, value: (r) => `${r.className}-${r.sectionName}`, cell: (r) => `${r.className}-${r.sectionName}` },
              { key: 'days', header: 'Days', align: 'right', sortBy: (r) => r.days, value: (r) => r.days, cell: (r) => r.days },
              { key: 'present', header: 'Present', align: 'right', sortBy: (r) => r.present, value: (r) => r.present, cell: (r) => r.present },
              { key: 'absent', header: 'Absent', align: 'right', sortBy: (r) => r.absent, value: (r) => r.absent, cell: (r) => r.absent },
              { key: 'late', header: 'Late', align: 'right', sortBy: (r) => r.late, value: (r) => r.late, cell: (r) => r.late },
              { key: 'half', header: 'Half', align: 'right', sortBy: (r) => r.halfDay, value: (r) => r.halfDay, cell: (r) => r.halfDay },
              { key: 'percent', header: '%', align: 'right', sortBy: (r) => Number(r.percent ?? -1), value: (r) => Number(r.percent ?? 0), cell: (r) => <Badge tone={r.low ? 'bad' : 'ok'}>{pct(r.percent)}</Badge> },
            ]}
          />
        )}
      </Card>
    </>
  );
}

function CollectionReport({ f, setF }: FP) {
  const exp = useExport();
  const params = { from: f.from, to: f.to };
  const q = useApi<any>(['report-col', params], '/reports/collection', params, { keep: true });
  const d = q.data;
  return (
    <>
      <div className="row-wrap">
        <Input type="date" aria-label="From" value={f.from || d?.from || ''} onChange={(e) => setF({ from: e.target.value })} style={{ width: 170 }} />
        <Input type="date" aria-label="To" value={f.to || d?.to || ''} onChange={(e) => setF({ to: e.target.value })} style={{ width: 170 }} />
        <div className="grow" />
        <Button icon={<Download />} onClick={() => exp('/reports/collection', params)}>Export CSV</Button>
      </div>
      {q.error && !d ? <ErrorState error={q.error} /> : !d ? <SkeletonList /> : (
        <div className="grid grid-3">
          <Stat label="Collected" value={inr(d.total.amountPaise)} sub={`${d.total.count} payments · ${fmtDate(d.from)} – ${fmtDate(d.to)}`} />
          <Card className="span-2" title="By method">{d.byMethod.length ? <Donut data={d.byMethod.map((m: any) => ({ label: METHOD_LABEL[m.method], value: m.amountPaise }))} format={(v) => inrShort(v)} /> : <Empty title="No payments" />}</Card>
          <Card className="span-2" title="Daily collection"><BarChart ariaLabel="Daily collection" data={d.daily.map((x: any) => ({ label: x.date.slice(8), value: x.amountPaise / 100, hint: `${inr(x.amountPaise)} · ${x.count} payments` }))} format={(v) => inrShort(v * 100)} /></Card>
          <Card title="By class" pad={false}>
            <table className="table"><tbody>{d.byClass.map((c: any) => <tr key={c.className}><td>{c.className}</td><td className="t-right num bold">{inr(c.amountPaise)}</td></tr>)}</tbody></table>
          </Card>
        </div>
      )}
    </>
  );
}

function DefaultersReport({ f, setF }: FP) {
  const mobile = useIsMobile();
  const exp = useExport();
  const params = { classId: f.classId };
  const q = useApi<any>(['report-def', params], '/reports/defaulters', params, { keep: true });
  const d = q.data;
  return (
    <>
      <div className="row-wrap">
        <div style={{ width: 200 }}><ClassSelect value={f.classId} onChange={(v) => setF({ classId: v })} /></div>
        <div className="grow" />
        <Button icon={<Download />} onClick={() => exp('/reports/defaulters', params)}>Export CSV</Button>
      </div>
      {d && <div className="grid grid-2"><Stat label="Students with overdue fees" value={d.summary.students} /><Stat label="Total overdue" value={<span style={{ color: 'var(--bad)' }}>{inr(d.summary.duePaise)}</span>} sub="Including late fees" /></div>}
      <Card pad={false}>
        {q.error && !d ? <ErrorState error={q.error} /> : !d ? <SkeletonList /> : d.items.length === 0 ? <Empty title="No overdue fees" /> : mobile ? (
          <div>{d.items.map((r: any) => (
            <div key={r.id} className="m-item">
              <Link to={`/students/${r.id}`} className="grow" style={{ color: 'inherit' }}><div className="t">{fullName(r)}</div><div className="s">{r.className}-{r.sectionName} · {r.daysOverdue} days · {r.guardianName}</div></Link>
              <span className="bold num" style={{ color: 'var(--bad)' }}>{inr(r.duePaise)}</span>
              {r.guardianPhone && <a href={`tel:${r.guardianPhone}`} className="btn btn-ghost btn-icon btn-sm" aria-label="Call guardian"><Phone /></a>}
            </div>
          ))}</div>
        ) : (
          <DataTable
            id="report-defaulters" title="Fee defaulters" rows={d.items as any[]} rowKey={(r) => r.id}
            exportable={{ fileName: 'fee-defaulters' }}
            columns={[
              { key: 'student', header: 'Student', required: true, sortBy: (r) => fullName(r), value: (r) => fullName(r), cell: (r) => <Link to={`/students/${r.id}`} className="bold">{fullName(r)}</Link> },
              { key: 'class', header: 'Class', sortBy: (r) => `${r.className}-${r.sectionName}`, value: (r) => `${r.className}-${r.sectionName}`, cell: (r) => `${r.className}-${r.sectionName}` },
              { key: 'invoices', header: 'Invoices', align: 'right', sortBy: (r) => r.invoices, value: (r) => r.invoices, cell: (r) => r.invoices },
              { key: 'oldest', header: 'Oldest due', sortBy: (r) => r.oldestDue, value: (r) => fmtDate(r.oldestDue), cell: (r) => fmtDate(r.oldestDue) },
              { key: 'days', header: 'Days overdue', align: 'right', sortBy: (r) => r.daysOverdue, value: (r) => r.daysOverdue, cell: (r) => r.daysOverdue },
              { key: 'guardian', header: 'Guardian', value: (r) => [r.guardianName, r.guardianPhone].filter(Boolean).join(' · '), cell: (r) => <>{r.guardianName}<div className="tiny muted">{r.guardianPhone && <a href={`tel:${r.guardianPhone}`}>{r.guardianPhone}</a>}</div></> },
              { key: 'due', header: 'Due', align: 'right', sortBy: (r) => r.duePaise, value: (r) => r.duePaise / 100, cell: (r) => <span className="bold" style={{ color: 'var(--bad)' }}>{inr(r.duePaise)}</span> },
            ]}
          />
        )}
      </Card>
    </>
  );
}

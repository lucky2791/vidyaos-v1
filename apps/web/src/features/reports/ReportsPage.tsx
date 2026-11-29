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
import { ClassSelect, SectionSelect } from '../shared';

type Tab = 'attendance' | 'collection' | 'defaulters';

export default function ReportsPage() {
  const { can } = useAuth();
  const [f, setF] = useSearchState({ tab: 'attendance', from: '', to: '', classId: '', sectionId: '' });
  const tabs: { value: Tab; label: string }[] = [{ value: 'attendance', label: 'Attendance' }];
  if (can('reports.read')) tabs.push({ value: 'collection', label: 'Fee collection' }, { value: 'defaulters', label: 'Fee defaulters' });
  const tab = (tabs.find((t) => t.value === f.tab)?.value ?? 'attendance') as Tab;
  return (
    <Page title="Reports" sub="Filter, review and export to Excel (CSV)">
      <div className="stack">
        <Tabs value={tab} onChange={(v) => setF({ tab: v })} items={tabs} />
        {tab === 'attendance' && <AttendanceReport f={f} setF={setF} />}
        {tab === 'collection' && <CollectionReport f={f} setF={setF} />}
        {tab === 'defaulters' && <DefaultersReport f={f} setF={setF} />}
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
          <Stat label="Average attendance" value={pct(d.summary.averagePercent)} />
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
          <div className="table-wrap" style={{ maxHeight: 620 }}>
            <table className="table">
              <thead><tr><th>Student</th><th>Class</th><th className="t-right">Days</th><th className="t-right">Present</th><th className="t-right">Absent</th><th className="t-right">Late</th><th className="t-right">Half</th><th className="t-right">%</th></tr></thead>
              <tbody>{d.items.map((r: any) => (
                <tr key={r.id}>
                  <td><Link to={`/students/${r.id}`} className="bold">{fullName(r)}</Link> <span className="tiny muted mono">{r.admissionNo}</span></td>
                  <td>{r.className}-{r.sectionName}</td>
                  <td className="t-right num">{r.days}</td><td className="t-right num">{r.present}</td><td className="t-right num">{r.absent}</td><td className="t-right num">{r.late}</td><td className="t-right num">{r.halfDay}</td>
                  <td className="t-right"><Badge tone={r.low ? 'bad' : 'ok'}>{pct(r.percent)}</Badge></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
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
          <div className="table-wrap" style={{ maxHeight: 620 }}>
            <table className="table">
              <thead><tr><th>Student</th><th>Class</th><th className="t-right">Invoices</th><th>Oldest due</th><th className="t-right">Days overdue</th><th>Guardian</th><th className="t-right">Due</th></tr></thead>
              <tbody>{d.items.map((r: any) => (
                <tr key={r.id}>
                  <td><Link to={`/students/${r.id}`} className="bold">{fullName(r)}</Link></td><td>{r.className}-{r.sectionName}</td>
                  <td className="t-right num">{r.invoices}</td><td>{fmtDate(r.oldestDue)}</td><td className="t-right num">{r.daysOverdue}</td>
                  <td>{r.guardianName}<div className="tiny muted">{r.guardianPhone && <a href={`tel:${r.guardianPhone}`}>{r.guardianPhone}</a>}</div></td>
                  <td className="t-right bold num" style={{ color: 'var(--bad)' }}>{inr(r.duePaise)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

import { useAuth } from '@/lib/auth';
import { Link } from 'react-router-dom';
import { Download, FileText } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api, download, openPdf } from '@/lib/api';
import { useSearchState } from '@/lib/hooks';
import { fmtDate, inr } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Input, SkeletonList, Stat, Tabs, useConfirm, useToast } from '@/ui';
import { DataTable, type Column } from '@/ui/DataTable';
import { Page } from '@/layout/Shell';

type Row = Record<string, any>;
type FP = { f: Record<string, string>; setF: (p: Record<string, string>) => void };

export default function RevenuePage() {
  const [f, setF] = useSearchState({ tab: 'received', from: '', to: '' });
  return (
    <Page title="Revenue & GST" sub="Money actually received for VidyaOS plans">
      <div className="stack">
        <Tabs value={f.tab} onChange={(v) => setF({ tab: v })} items={[{ value: 'received', label: 'Received' }, { value: 'gst', label: 'GST register' }, { value: 'renewals', label: 'Renewals' }]} />
        {f.tab === 'gst' ? <Gst f={f} setF={setF} /> : f.tab === 'renewals' ? <Renewals /> : <Received f={f} setF={setF} />}
      </div>
    </Page>
  );
}

/** Empty dates mean this financial year, from 1 April. */
function Bar({ f, setF, data, path }: FP & { data?: Row; path: string }) {
  const toast = useToast();
  return (
    <div className="row-wrap">
      <Input type="date" aria-label="From" value={f.from || data?.from || ''} onChange={(e) => setF({ from: e.target.value })} style={{ width: 170 }} />
      <Input type="date" aria-label="To" value={f.to || data?.to || ''} onChange={(e) => setF({ to: e.target.value })} style={{ width: 170 }} />
      <div className="grow" />
      <Button icon={<Download />} onClick={() => download(path, { from: f.from!, to: f.to!, format: 'csv' }).then(() => toast.ok('Report downloaded'), toast.error)}>Export CSV</Button>
    </div>
  );
}

const text = (key: string, header: string, get: (r: Row) => string, required = false): Column<Row> => ({ key, header, required, value: get, sortBy: get, cell: get });
const money = (key: string, header: string, get: (r: Row) => number): Column<Row> => ({ key, header, align: 'right', value: (r) => get(r) / 100, sortBy: get, cell: (r) => inr(get(r)) });
const pdf = (id: string) => <Button size="sm" variant="ghost" icon={<FileText />} onClick={() => openPdf(`/platform/accounts/invoices/${id}.pdf`)}>PDF</Button>;

function Received({ f, setF }: FP) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const query = { from: f.from!, to: f.to! };
  const q = useApi<any>(['revenue', 'received', query], '/platform/accounts', query, { keep: true, staleTime: 0 });
  const d = q.data;
  const issue = async () => {
    if (!(await ask({ title: 'Raise the missing tax invoices?', body: 'They are dated today and cannot be deleted. Ask your accountant first if the payments are from an earlier month.', confirm: 'Raise invoices' }))) return;
    try {
      const r = await api<{ issued: number }>('/platform/accounts/invoices/issue-missing', { method: 'POST' });
      toast.ok(`${r.issued} tax invoices raised`);
      void qc.invalidateQueries({ queryKey: ['revenue'] });
    } catch (e) { toast.error(e); }
  };
  if (q.error && !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!d) return <SkeletonList />;
  return (
    <>
      <Bar f={f} setF={setF} data={d} path="/platform/accounts" />
      <div className="grid grid-3">
        <Stat label="Received, with GST" value={inr(d.total.amountPaise)} sub={`${d.total.count} payments`} />
        <Stat label="Before GST" value={inr(d.total.basePaise)} />
        <Stat label="GST collected" value={inr(d.total.gstPaise)} />
      </div>
      {d.tests > 0 && <Alert tone="info">{d.tests} test payments are listed below but not counted.</Alert>}
      {d.withoutInvoice > 0 && (
        <Alert tone="warn">
          {d.withoutInvoice} payments have no tax invoice. {can('platform.billing.manage') && <Button size="sm" onClick={issue}>Raise missing invoices</Button>}
        </Alert>
      )}
      <div className="grid grid-2">
        {[{ title: 'By month', rows: d.byMonth }, { title: 'By plan', rows: d.byPlan }].map((g) => (
          <Card key={g.title} title={g.title} pad={false}>
            {g.rows.length === 0 ? <Empty title="No payments" /> : (
              <table className="table"><tbody>{g.rows.map((r: Row) => <tr key={r.name}><td>{r.name}</td><td className="t-right muted">{r.count}</td><td className="t-right num bold">{inr(r.amountPaise)}</td></tr>)}</tbody></table>
            )}
          </Card>
        ))}
      </div>
      <Card pad={false}>
        {d.items.length === 0 ? <Empty title="No payments on these dates" /> : (
          <div style={{ overflowX: 'auto' }}>
            <DataTable id="plan-receipts" title="Plan payments" rows={d.items as Row[]} rowKey={(r) => r.id} exportable={{ fileName: 'plan-payments' }} columns={[
              text('date', 'Date', (r) => fmtDate(r.date)),
              { key: 'school', header: 'School', required: true, value: (r) => r.school, sortBy: (r) => r.school, cell: (r) => <>{r.schoolId ? <Link to={`/schools/${r.schoolId}`} className="bold">{r.school}</Link> : r.school} {r.test && <Badge>test</Badge>}</> },
              text('type', 'Type', (r) => (r.source === 'signup' ? 'New school' : 'Renewal')), text('plan', 'Plan', (r) => `${r.plan} · ${r.cycle} · ${r.students}`),
              text('mode', 'Mode', (r) => r.mode), text('ref', 'Reference', (r) => r.reference),
              money('base', 'Before GST', (r) => r.basePaise), money('gst', 'GST', (r) => r.gstPaise), money('total', 'Total', (r) => r.amountPaise),
              { key: 'invoice', header: 'Tax invoice', value: (r) => r.invoiceNo ?? '', cell: (r) => (r.invoiceId ? <span className="row">{r.invoiceNo} {pdf(r.invoiceId)}</span> : '—') },
            ]} />
          </div>
        )}
      </Card>
      {dialog}
    </>
  );
}

function Gst({ f, setF }: FP) {
  const query = { from: f.from!, to: f.to! };
  const q = useApi<any>(['revenue', 'gst', query], '/platform/accounts/gst', query, { keep: true, staleTime: 0 });
  const d = q.data;
  if (q.error && !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!d) return <SkeletonList />;
  return (
    <>
      <Bar f={f} setF={setF} data={d} path="/platform/accounts/gst" />
      <Alert tone="info">From the tax invoices raised. Have your accountant check it before filing; credit notes are not handled here.</Alert>
      <div className="grid grid-4">
        <Stat label="Taxable value" value={inr(d.total.basePaise)} />
        <Stat label="CGST" value={inr(d.total.cgstPaise)} />
        <Stat label="SGST" value={inr(d.total.sgstPaise)} />
        <Stat label="IGST" value={inr(d.total.igstPaise)} />
      </div>
      <Card pad={false}>
        {d.items.length === 0 ? <Empty title="No tax invoices on these dates" /> : (
          <div style={{ overflowX: 'auto' }}>
            <DataTable id="gst-register" title="GST register" rows={d.items as Row[]} rowKey={(r) => r.id} exportable={{ fileName: 'gst-register' }} columns={[
              { key: 'number', header: 'Invoice', required: true, value: (r) => r.number, sortBy: (r) => r.number, cell: (r) => <>{r.number} {r.test && <Badge>test</Badge>}</> },
              text('date', 'Date', (r) => fmtDate(r.date)), text('buyer', 'School', (r) => r.buyer), text('state', 'Place of supply', (r) => r.state),
              money('base', 'Taxable', (r) => r.basePaise), money('cgst', 'CGST', (r) => r.cgstPaise), money('sgst', 'SGST', (r) => r.sgstPaise),
              money('igst', 'IGST', (r) => r.igstPaise), money('total', 'Total', (r) => r.totalPaise),
              { key: 'pdf', header: '', cell: (r) => pdf(r.id) },
            ]} />
          </div>
        )}
      </Card>
    </>
  );
}

function Renewals() {
  const q = useApi<any>(['revenue', 'renewals'], '/platform/accounts/renewals', undefined, { staleTime: 0 });
  const d = q.data;
  if (q.error && !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!d) return <SkeletonList />;
  return (
    <Card pad={false}>
      {d.items.length === 0 ? <Empty title="No renewals in the next 60 days" /> : d.items.map((r: Row) => (
        <Link key={r.id} to={`/schools/${r.id}`} className="m-item">
          <span className="grow"><span className="t" style={{ display: 'block' }}>{r.name}</span><span className="s">{r.plan} · {r.students} students · {[r.phone, r.email].filter(Boolean).join(' · ') || 'no contact saved'}</span></span>
          <Badge tone={r.paidUntil < d.today ? 'bad' : 'warn'}>{r.paidUntil < d.today ? 'Ended' : 'Ends'} {fmtDate(r.paidUntil)}</Badge>
        </Link>
      ))}
    </Card>
  );
}

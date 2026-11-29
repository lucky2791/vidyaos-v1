import { useEffect, useState } from 'react';
import { Download, FileText, Search } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api, download, openPdf } from '@/lib/api';
import { useDebounced, useIsMobile, useSearchState } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fullName, inr, METHOD_LABEL, todayLocal } from '@/lib/format';
import { Badge, Button, Card, Empty, ErrorState, Input, Pager, Select, SkeletonList, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { DataTable, allPages } from '@/ui/DataTable';

export default function PaymentsPage() {
  const { can } = useAuth();
  const mobile = useIsMobile();
  const toast = useToast();
  const monthStart = todayLocal().slice(0, 8) + '01';
  const [f, setF] = useSearchState({ q: '', from: monthStart, to: todayLocal(), method: '', page: '1' });
  const [q, setQ] = useState(f.q);
  const dq = useDebounced(q);
  useEffect(() => { if (dq !== f.q) setF({ q: dq, page: '1' }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const page = Number(f.page) || 1;
  const pageSize = 25;
  const params = { ...f, page, pageSize };
  const res = useApi<any>(['payments', params], '/fees/payments', params, { keep: true });
  const items: any[] = res.data?.items ?? [];

  const filters = (
    <>
      <div className="input-icon"><Search /><Input placeholder="Receipt no., student" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search payments" /></div>
      <Input type="date" value={f.from} onChange={(e) => setF({ from: e.target.value, page: '1' })} aria-label="From date" style={{ width: mobile ? '100%' : 160 }} />
      <Input type="date" value={f.to} onChange={(e) => setF({ to: e.target.value, page: '1' })} aria-label="To date" style={{ width: mobile ? '100%' : 160 }} />
      <Select value={f.method} onChange={(e) => setF({ method: e.target.value, page: '1' })} aria-label="Method"><option value="">All methods</option>{Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
    </>
  );

  return (
    <Page title="Payments" back={mobile ? '/fees' : undefined} sub={res.data ? `${res.data.total.toLocaleString('en-IN')} payments · ${inr(res.data.totals.amountPaise)} collected` : ' '}
      actions={can('reports.read') && <Button icon={<Download />} onClick={() => download('/fees/payments/export.csv', { from: f.from, to: f.to, method: f.method, q: f.q }).then(() => toast.ok('Export downloaded'), toast.error)}>Export CSV</Button>}>
      <Card pad={false}>
        <div className="toolbar" style={mobile ? { flexDirection: 'column', alignItems: 'stretch' } : undefined}>{filters}</div>
        {res.error && !res.data ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : !res.data ? <SkeletonList /> : items.length === 0 ? <Empty title="No payments in this period" /> : mobile ? (
          <div>{items.map((p) => (
            <button key={p.id} className="m-item" onClick={() => openPdf(`/fees/payments/${p.id}/receipt.pdf`)}>
              <div className="grow"><div className="t">{fullName(p)}</div><div className="s">{METHOD_LABEL[p.method]} · {fmtDateTime(p.paidAt)}</div><div className="tiny mono muted">{p.receiptNo}</div></div>
              <div className="bold num">{inr(p.amountPaise)}</div>
            </button>
          ))}</div>
        ) : (
          <DataTable
            id="payments" title="Payments" rows={items} rowKey={(p) => p.id}
            exportable={can('reports.read') ? { fileName: 'payments', all: () => allPages((n, size) => api('/fees/payments', { query: { ...params, page: n, pageSize: size } })) } : undefined}
            columns={[
              { key: 'receipt', header: 'Receipt', required: true, value: (p) => p.receiptNo, cell: (p) => <span className="mono">{p.receiptNo}</span> },
              { key: 'date', header: 'Date', value: (p) => fmtDateTime(p.paidAt), cell: (p) => <span className="nowrap">{fmtDateTime(p.paidAt)}</span> },
              { key: 'student', header: 'Student', value: (p) => `${fullName(p)} (${p.className}-${p.sectionName})`, cell: (p) => <><div className="bold">{fullName(p)}</div><div className="tiny muted">{p.className}-{p.sectionName}</div></> },
              { key: 'invoice', header: 'Invoice', value: (p) => `${p.invoiceNumber} ${p.periodLabel}`, cell: (p) => <><div className="mono small">{p.invoiceNumber}</div><div className="tiny muted">{p.periodLabel}</div></> },
              { key: 'method', header: 'Method', value: (p) => `${METHOD_LABEL[p.method]}${p.gateway ? ' (online)' : ''}${p.reference ? ` ${p.reference}` : ''}`, cell: (p) => <><Badge tone={p.gateway ? 'brand' : ''}>{METHOD_LABEL[p.method]}{p.gateway ? ' · online' : ''}</Badge>{p.reference && <div className="tiny muted">{p.reference}</div>}</> },
              { key: 'by', header: 'Collected by', value: (p) => p.receivedByName ?? 'Parent app', cell: (p) => <span className="small">{p.receivedByName ?? <span className="muted">Parent app</span>}</span> },
              { key: 'amount', header: 'Amount', align: 'right', value: (p) => p.amountPaise / 100, cell: (p) => <span className="bold">{inr(p.amountPaise)}</span> },
              { key: 'open', header: 'Receipt PDF', required: true, cell: (p) => <Button size="sm" variant="ghost" icon={<FileText />} onClick={() => openPdf(`/fees/payments/${p.id}/receipt.pdf`)}>Receipt</Button> },
            ]}
          />
        )}
        <Pager page={page} pageSize={pageSize} total={res.data?.total ?? 0} onPage={(p) => setF({ page: String(p) })} />
      </Card>
    </Page>
  );
}

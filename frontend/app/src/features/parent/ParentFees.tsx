import { useState } from 'react';
import { FileText, IndianRupee } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { openPdf } from '@/lib/api';
import { useIsMobile } from '@/lib/hooks';
import { fmtDate, fmtDateTime, inr, INVOICE_TONE, METHOD_LABEL } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Segmented, Spinner } from '@/ui';
import { Page } from '@/layout/Shell';
import { ChildSwitcher, useChild } from './common';
import { Checkout } from './Checkout';

export default function ParentFees() {
  const { me } = useAuth();
  const mobile = useIsMobile();
  const { child, select } = useChild();
  const [view, setView] = useState<'invoices' | 'receipts'>('invoices');
  const [paying, setPaying] = useState<any | null>(null);
  const inv = useApi<any[]>(['parent-invoices', child?.id], child ? `/parent/children/${child.id}/invoices` : null);
  const pays = useApi<any[]>(['parent-payments'], '/parent/payments');
  const online = me?.settings?.['payments.online_enabled'] !== false;
  if (!child) return <Page title="Fees"><Empty title="No children linked" /></Page>;

  const invoices = inv.data ?? [];
  const open = invoices.filter((i) => ['due', 'partial', 'overdue'].includes(i.status));
  const due = open.reduce((t, i) => t + i.balancePaise, 0);
  const receipts = (pays.data ?? []).filter((p) => p.studentId === child.id);

  return (
    <Page title="Fees">
      <div className="col gap-12">
        <ChildSwitcher kids={me!.children} value={child.id} onChange={select} />
        <div className="card card-pad row between" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div><div className="small muted">Total due for {child.firstName}</div><div className="bold num" style={{ fontSize: 28, color: due ? 'var(--bad)' : 'var(--ok)' }}>{inr(due)}</div><div className="tiny muted">{open.length} unpaid invoice{open.length === 1 ? '' : 's'}</div></div>
          {due > 0 && online && <Button variant="primary" size="lg" icon={<IndianRupee />} onClick={() => setPaying({ ...open[open.length - 1], studentName: `${child.firstName} ${child.lastName}` })}>Pay oldest due</Button>}
        </div>
        {!online && <Alert tone="info">Online payment is turned off by the school. Please pay at the fee counter.</Alert>}
        <Segmented value={view} onChange={setView} items={[{ value: 'invoices', label: 'Invoices' }, { value: 'receipts', label: 'Receipts' }]} ariaLabel="Fees view" />
        {view === 'invoices' ? (
          inv.error && !inv.data ? <ErrorState error={inv.error} onRetry={() => inv.refetch()} /> : !inv.data ? <Spinner /> : invoices.length === 0 ? <Empty title="No invoices yet" /> : (
            <div className="m-list">
              {invoices.map((i) => {
                const unpaid = i.balancePaise > 0 && i.status !== 'cancelled';
                return (
                  <div key={i.id} className="m-item" style={{ cursor: 'default', flexWrap: mobile ? 'wrap' : 'nowrap' }}>
                    <div className="grow" style={{ minWidth: 160 }}>
                      <div className="t">{i.periodLabel}</div>
                      <div className="s">{i.number} · due {fmtDate(i.dueDate, 'short')}{i.lateFeePaise ? ` · late fee ${inr(i.lateFeePaise)}` : ''}</div>
                    </div>
                    <div className="right"><div className="bold num">{inr(unpaid ? i.balancePaise : i.totalPaise)}</div><Badge tone={INVOICE_TONE[i.status]}>{i.status === 'partial' ? 'part paid' : i.status}</Badge></div>
                    <Button size="sm" variant="ghost" icon={<FileText />} aria-label={`Invoice PDF ${i.periodLabel}`} onClick={() => openPdf(`/fees/invoices/${i.id}/invoice.pdf`)}>PDF</Button>
                    {unpaid && online && <Button variant="primary" size="sm" onClick={() => setPaying({ ...i, studentName: `${child.firstName} ${child.lastName}` })}>Pay</Button>}
                  </div>
                );
              })}
            </div>
          )
        ) : (
          !pays.data ? <Spinner /> : receipts.length === 0 ? <Empty title="No payments yet" /> : (
            <div className="m-list">
              {receipts.map((p) => (
                <button key={p.id} className="m-item" onClick={() => openPdf(`/fees/payments/${p.id}/receipt.pdf`)}>
                  <span className="m-icon"><FileText /></span>
                  <div className="grow"><div className="t">{inr(p.amountPaise)} · {p.periodLabel}</div><div className="s">{METHOD_LABEL[p.method]} · {fmtDateTime(p.paidAt)}</div><div className="tiny mono muted">{p.receiptNo}</div></div>
                </button>
              ))}
            </div>
          )
        )}
      </div>
      {paying && <Checkout invoice={paying} onClose={() => setPaying(null)} />}
    </Page>
  );
}

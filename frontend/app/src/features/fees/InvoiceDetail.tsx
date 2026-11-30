import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ban, BadgePercent, FileText, HandCoins, Printer, Undo2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api, openPdf } from '@/lib/api';
import { fmtDate, fmtDateTime, fullName, inr, INVOICE_TONE, METHOD_LABEL, rupeesToPaise } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, Spinner, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

export default function InvoiceDetail() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const q = useApi<any>(['invoice', id], `/fees/invoices/${id}`);
  const [modal, setModal] = useState<'collect' | 'discount' | 'cancel' | null>(null);
  const [reversing, setReversing] = useState<any>(null);
  const inv = q.data;
  if (q.error && !inv) return <Page title="Invoice" back="/fees"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Page>;
  if (!inv) return <Page title="Invoice" back="/fees"><Spinner /></Page>;
  const open = !['paid', 'cancelled'].includes(inv.status);

  return (
    <Page title={inv.number} back="/fees" sub={`${inv.periodLabel} · ${fullName(inv)} · ${inv.className}-${inv.sectionName}`} crumbs={<><Link to="/fees">Fees</Link> / {inv.number}</>}
      actions={<>
        <Button icon={<Printer />} onClick={() => openPdf(`/fees/invoices/${id}/invoice.pdf`)}>Print invoice</Button>
        {open && can('fees.write') && <Button icon={<BadgePercent />} onClick={() => setModal('discount')}>Concession</Button>}
        {open && can('fees.write') && inv.paidPaise === 0 && <Button icon={<Ban />} onClick={() => setModal('cancel')}>Cancel</Button>}
        {open && can('fees.collect') && <Button variant="primary" icon={<HandCoins />} onClick={() => setModal('collect')}>Collect payment</Button>}
      </>}>
      <div className="grid grid-3">
        <Card className="span-2" title={<div className="row"><h2>Invoice</h2><Badge tone={INVOICE_TONE[inv.status]}>{inv.status}</Badge></div>} pad={false}>
          <div className="card-b row-wrap gap-16 small">
            <div><div className="muted">Student</div><Link to={`/students/${inv.studentId}`} className="bold">{fullName(inv)}</Link> <span className="mono muted">{inv.admissionNo}</span></div>
            <div><div className="muted">Issued</div><b>{fmtDate(inv.issueDate)}</b></div>
            <div><div className="muted">Due</div><b>{fmtDate(inv.dueDate)}</b></div>
          </div>
          <table className="table">
            <thead><tr><th>Fee head</th><th className="t-right">Amount</th></tr></thead>
            <tbody>
              {inv.lines.map((l: any) => <tr key={l.id}><td>{l.description}</td><td className="t-right num">{inr(l.amountPaise)}</td></tr>)}
              {inv.lateFeePaise > 0 && <tr><td>Late fee</td><td className="t-right num" style={{ color: 'var(--bad)' }}>{inr(inv.lateFeePaise)}</td></tr>}
              {inv.discountPaise > 0 && <tr><td>Concession</td><td className="t-right num" style={{ color: 'var(--ok)' }}>−{inr(inv.discountPaise)}</td></tr>}
              <tr><td className="bold">Total</td><td className="t-right bold num">{inr(inv.totalPaise)}</td></tr>
              <tr><td>Paid</td><td className="t-right num">{inr(inv.paidPaise)}</td></tr>
              <tr><td className="bold">Balance</td><td className="t-right bold num" style={{ fontSize: 16, color: inv.balancePaise ? 'var(--bad)' : 'var(--ok)' }}>{inr(inv.balancePaise)}</td></tr>
            </tbody>
          </table>
        </Card>
        <Card title="Payments" pad={false}>
          {inv.payments.length === 0 ? <Empty title="No payments yet" /> : inv.payments.map((p: any) => (
            <div key={p.id} className="m-item" style={{ cursor: 'default' }}>
              <div className="grow"><div className="bold num">{inr(p.amountPaise)}</div><div className="tiny muted">{METHOD_LABEL[p.method]} · {fmtDateTime(p.paidAt)}{p.receivedByName ? ` · ${p.receivedByName}` : ''}</div><div className="tiny mono">{p.receiptNo}</div></div>
              <Button size="sm" icon={<FileText />} onClick={() => openPdf(`/fees/payments/${p.id}/receipt.pdf`)}>Receipt</Button>
              {can('fees.write') && <Button size="sm" variant="ghost" icon={<Undo2 />} onClick={() => setReversing(p)}>Reverse</Button>}
            </div>
          ))}
        </Card>
      </div>
      {modal === 'collect' && <CollectPayment inv={inv} onClose={() => setModal(null)} />}
      {modal === 'discount' && <Discount inv={inv} onClose={() => setModal(null)} />}
      {modal === 'cancel' && <CancelInvoice inv={inv} onClose={() => setModal(null)} />}
      {reversing && <Reverse inv={inv} payment={reversing} onClose={() => setReversing(null)} />}
    </Page>
  );
}

function useInvoiceSaver(inv: any, onClose: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<any>, success: string) => {
    setBusy(true); setErr(null);
    try {
      const r = await fn();
      qc.setQueryData(['invoice', inv.id], r.invoice ?? r);
      void qc.invalidateQueries({ queryKey: ['invoices'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['payments'] });
      // The school may require an administrator's approval first.
      toast.ok(r.pending ? 'Sent to an administrator for approval' : success);
      onClose();
      return r;
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  return { busy, err, run };
}

function Reverse({ inv, payment, onClose }: { inv: any; payment: any; onClose: () => void }) {
  const { busy, err, run } = useInvoiceSaver(inv, onClose);
  // Money taken online did arrive: it can only be given back.
  const kinds = payment.gateway ? ['refunded'] : payment.method === 'cheque' ? ['bounced', 'refunded', 'mistake'] : ['mistake', 'refunded'];
  const label: Record<string, string> = { mistake: 'Wrong entry', bounced: 'Cheque bounced', refunded: 'Money returned' };
  const [kind, setKind] = useState(kinds[0]!);
  const [reason, setReason] = useState('');
  const [refundMethod, setRefundMethod] = useState(payment.gateway ? payment.method : 'cash');
  const [refundReference, setRefundReference] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => api(`/fees/payments/${payment.id}/reverse`, { body: { kind, reason, ...(kind === 'refunded' ? { refundMethod, refundReference: refundReference || undefined } : {}) } }), 'Payment reversed');
  };
  return (
    <Modal open onClose={onClose} title={`Reverse ${payment.receiptNo}`} footer={<><Button onClick={onClose}>Keep payment</Button><Button variant="danger" type="submit" form="reverse-form" loading={busy}>Reverse {inr(payment.amountPaise)}</Button></>}>
      <form id="reverse-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Alert tone="warn">The bill becomes unpaid by this amount and the parent is told. This cannot be undone.{payment.gateway ? ' No money is sent from here: return it from your payment gateway first.' : ''}</Alert>
        <Field label="What happened" htmlFor="rv-kind"><Select id="rv-kind" value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map((k) => <option key={k} value={k}>{label[k]}</option>)}</Select></Field>
        {kind === 'refunded' && (
          <div className="form-grid">
            <Field label="Returned by" htmlFor="rv-method"><Select id="rv-method" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>{Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Refund reference" htmlFor="rv-ref"><Input id="rv-ref" value={refundReference} onChange={(e) => setRefundReference(e.target.value)} /></Field>
          </div>
        )}
        <Field label="Reason" htmlFor="rv-reason"><Input id="rv-reason" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
      </form>
    </Modal>
  );
}

function CollectPayment({ inv, onClose }: { inv: any; onClose: () => void }) {
  const { busy, err, run } = useInvoiceSaver(inv, onClose);
  const [amount, setAmount] = useState(String(inv.balancePaise / 100));
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await api(`/fees/invoices/${inv.id}/payments`, { body: { amountPaise: rupeesToPaise(amount), method, reference: reference || undefined } });
      void openPdf(`/fees/payments/${r.paymentId}/receipt.pdf`);
      return r;
    }, 'Payment recorded — receipt opened');
  };
  return (
    <Modal open onClose={onClose} title="Collect payment" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="collect-form" loading={busy}>Record & print receipt</Button></>}>
      <form id="collect-form" onSubmit={submit} className="col gap-12">
        {err && <Alert tone="bad">{err}</Alert>}
        <div className="small muted">{fullName(inv)} · {inv.number} · balance <b>{inr(inv.balancePaise)}</b></div>
        <div className="form-grid">
          <Field label="Amount (₹)" htmlFor="cp-amt"><Input id="cp-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
          <Field label="Method" htmlFor="cp-method"><Select id="cp-method" value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI (counter QR)</option><option value="card">Card (POS)</option><option value="cheque">Cheque</option><option value="bank_transfer">Bank transfer</option></Select></Field>
          {method !== 'cash' && <Field label={method === 'cheque' ? 'Cheque no. & bank' : 'Transaction reference'} className="full" htmlFor="cp-ref"><Input id="cp-ref" value={reference} onChange={(e) => setReference(e.target.value)} required={['cheque', 'bank_transfer'].includes(method)} /></Field>}
        </div>
      </form>
    </Modal>
  );
}

function Discount({ inv, onClose }: { inv: any; onClose: () => void }) {
  const { busy, err, run } = useInvoiceSaver(inv, onClose);
  const [amount, setAmount] = useState(String(inv.discountPaise / 100 || ''));
  const [reason, setReason] = useState('');
  return (
    <Modal open onClose={onClose} title="Concession / discount" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="disc-form" loading={busy}>Apply</Button></>}>
      <form id="disc-form" className="col gap-12" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/fees/invoices/${inv.id}/discount`, { body: { amountPaise: rupeesToPaise(amount || '0'), reason } }), 'Concession applied'); }}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Concession amount (₹)" hint="Replaces any earlier concession on this invoice." htmlFor="d-amt"><Input id="d-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
        <Field label="Reason (saved in the audit log)" htmlFor="d-reason"><Input id="d-reason" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} placeholder="Sibling concession, staff ward…" /></Field>
      </form>
    </Modal>
  );
}

function CancelInvoice({ inv, onClose }: { inv: any; onClose: () => void }) {
  const { busy, err, run } = useInvoiceSaver(inv, onClose);
  const [reason, setReason] = useState('');
  return (
    <Modal open onClose={onClose} title="Cancel invoice" footer={<><Button onClick={onClose}>Keep invoice</Button><Button variant="danger" type="submit" form="cancel-form" loading={busy}>Cancel invoice</Button></>}>
      <form id="cancel-form" className="col gap-12" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/fees/invoices/${inv.id}/cancel`, { body: { reason } }), 'Invoice cancelled'); }}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Alert tone="warn">The parent will no longer see {inv.number}. This cannot be undone.</Alert>
        <Field label="Reason" htmlFor="c-reason"><Input id="c-reason" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
      </form>
    </Modal>
  );
}

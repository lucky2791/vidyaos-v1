import { useState, type FormEvent } from 'react';
import { HandCoins, Plus, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api, openPdf } from '@/lib/api';
import { fmtDate, inr, rupeesToPaise, todayLocal } from '@/lib/format';
import { Alert, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, SkeletonList, errorMessage, useToast } from '@/ui';

interface Info {
  extras: { feeHeadId: string; name: string; frequency: string; amountPaise: number }[];
  concessions: { id: string; headName: string | null; kind: 'percent' | 'flat'; value: number; reason: string; by: string | null }[];
  heads: { id: string; name: string; frequency: string }[];
  family: { id: string; name: string }[];
  open: { id: string; number: string; periodLabel: string; dueDate: string; studentId: string; balancePaise: number }[];
}
type Which = 'extra' | 'concession' | 'charge' | 'collect' | null;

/** A student's own fees and concessions, extra bills, and collecting for the whole family. */
export default function StudentFees({ studentId }: { studentId: string }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useApi<Info>(['student-fees', studentId], `/fees/students/${studentId}`, undefined, { staleTime: 0 });
  const [open, setOpen] = useState<Which>(null);
  const d = q.data;
  if (q.error && !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!d) return <SkeletonList />;
  const write = can('fees.write');
  const done = (message: string) => {
    setOpen(null); toast.ok(message);
    void qc.invalidateQueries({ queryKey: ['student-fees', studentId] });
    void qc.invalidateQueries({ queryKey: ['student', studentId] });
    void qc.invalidateQueries({ queryKey: ['invoices'] });
  };
  const remove = async (path: string, body: unknown, message: string, method: 'PUT' | 'DELETE') => {
    try { await api(path, { method, body }); done(message); } catch (e) { toast.error(e); }
  };
  const due = d.open.reduce((t, i) => t + i.balancePaise, 0);

  return (
    <div className="stack">
      <div className="row-wrap">
        {can('fees.collect') && d.open.length > 0 && <Button variant="primary" icon={<HandCoins />} onClick={() => setOpen('collect')}>Collect for family ({inr(due)})</Button>}
        {write && <Button icon={<Plus />} onClick={() => setOpen('charge')}>Add a bill</Button>}
      </div>
      <div className="grid grid-2">
        <Card title="Only for this student" actions={write && <Button size="sm" icon={<Plus />} onClick={() => setOpen('extra')}>Add fee</Button>} pad={false}>
          {d.extras.length === 0 ? <Empty title="Only the class fees">For bus, hostel or an optional subject.</Empty> : d.extras.map((x) => (
            <div key={x.feeHeadId} className="m-item" style={{ cursor: 'default' }}>
              <div className="grow"><div className="t">{x.name}</div><div className="s">{inr(x.amountPaise)} · {x.frequency.replace('_', '-')}</div></div>
              {write && <Button size="sm" variant="ghost" iconOnly aria-label={`Remove ${x.name}`} icon={<Trash2 />} onClick={() => remove(`/fees/students/${studentId}/extras`, { feeHeadId: x.feeHeadId, amountPaise: 0 }, 'Fee removed', 'PUT')} />}
            </div>
          ))}
        </Card>
        <Card title="Standing concessions" actions={write && <Button size="sm" icon={<Plus />} onClick={() => setOpen('concession')}>Add concession</Button>} pad={false}>
          {d.concessions.length === 0 ? <Empty title="No concession">Applied by itself to every new bill.</Empty> : d.concessions.map((c) => (
            <div key={c.id} className="m-item" style={{ cursor: 'default' }}>
              <div className="grow"><div className="t">{c.kind === 'percent' ? `${c.value}%` : inr(c.value)} off {c.headName ?? 'the whole bill'}</div><div className="s">{[c.reason, c.by].filter(Boolean).join(' · ')}</div></div>
              {write && <Button size="sm" variant="ghost" iconOnly aria-label={`Remove concession ${c.reason}`} icon={<Trash2 />} onClick={() => remove(`/fees/students/${studentId}/concessions/${c.id}`, undefined, 'Concession removed', 'DELETE')} />}
            </div>
          ))}
        </Card>
      </div>
      {open === 'extra' && <ExtraForm studentId={studentId} heads={d.heads} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'concession' && <ConcessionForm studentId={studentId} heads={d.heads} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'charge' && <ChargeForm studentId={studentId} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'collect' && <Collect info={d} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}

interface FormProps { onClose: () => void; onDone: (message: string) => void }

function useSend(onDone: (m: string) => void) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true); setErr(null);
    try { await fn(); onDone(message); } catch (e) { setErr(errorMessage(e)); setBusy(false); }
  };
  return { busy, err, send };
}

function Shell({ title, id, busy, err, action, onClose, onSubmit, children }: { title: string; id: string; busy: boolean; err: string | null; action: string; onClose: () => void; onSubmit: () => void; children: React.ReactNode }) {
  return (
    <Modal open onClose={onClose} title={title} footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form={id} loading={busy}>{action}</Button></>}>
      <form id={id} className="col gap-12" onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit(); }}>
        {err && <Alert tone="bad">{err}</Alert>}
        {children}
      </form>
    </Modal>
  );
}

function ExtraForm({ studentId, heads, onClose, onDone }: FormProps & { studentId: string; heads: Info['heads'] }) {
  const { busy, err, send } = useSend(onDone);
  const [head, setHead] = useState(heads[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  return (
    <Shell title="Fee only for this student" id="sf-extra" action="Save" busy={busy} err={err} onClose={onClose}
      onSubmit={() => void send(() => api(`/fees/students/${studentId}/extras`, { method: 'PUT', body: { feeHeadId: head, amountPaise: rupeesToPaise(amount) } }), 'Fee saved. It is added to new bills.')}>
      <Field label="Fee head" htmlFor="sf-head" hint="Add new heads under Fees → Structure."><Select id="sf-head" value={head} onChange={(e) => setHead(e.target.value)}>{heads.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</Select></Field>
      <Field label="Amount each time (₹)" htmlFor="sf-amt"><Input id="sf-amt" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
    </Shell>
  );
}

function ConcessionForm({ studentId, heads, onClose, onDone }: FormProps & { studentId: string; heads: Info['heads'] }) {
  const { busy, err, send } = useSend(onDone);
  const [v, setV] = useState({ head: '', kind: 'percent', value: '', reason: '' });
  return (
    <Shell title="Standing concession" id="sf-con" action="Save" busy={busy} err={err} onClose={onClose}
      onSubmit={() => void send(() => api(`/fees/students/${studentId}/concessions`, { body: { feeHeadId: v.head || null, kind: v.kind, value: v.kind === 'percent' ? Number(v.value) : rupeesToPaise(v.value), reason: v.reason } }), 'Concession saved. It is applied to new bills.')}>
      <Field label="On" htmlFor="sc-head"><Select id="sc-head" value={v.head} onChange={(e) => setV({ ...v, head: e.target.value })}><option value="">The whole bill</option>{heads.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</Select></Field>
      <div className="form-grid">
        <Field label="Type" htmlFor="sc-kind"><Select id="sc-kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}><option value="percent">Percent</option><option value="flat">Rupees</option></Select></Field>
        <Field label={v.kind === 'percent' ? 'Percent off' : 'Rupees off'} htmlFor="sc-value"><Input id="sc-value" inputMode="decimal" required value={v.value} onChange={(e) => setV({ ...v, value: e.target.value })} /></Field>
      </div>
      <Field label="Reason" htmlFor="sc-reason"><Input id="sc-reason" required minLength={3} maxLength={100} placeholder="Sibling, staff ward, scholarship…" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field>
    </Shell>
  );
}

function ChargeForm({ studentId, onClose, onDone }: FormProps & { studentId: string }) {
  const { busy, err, send } = useSend(onDone);
  const [v, setV] = useState({ description: '', amount: '', dueDate: todayLocal() });
  return (
    <Shell title="Add a bill" id="sf-charge" action="Create bill" busy={busy} err={err} onClose={onClose}
      onSubmit={() => void send(() => api(`/fees/students/${studentId}/charges`, { body: { description: v.description, amountPaise: rupeesToPaise(v.amount), dueDate: v.dueDate } }), 'Bill created')}>
      <Field label="Title" htmlFor="ch-title"><Input id="ch-title" required minLength={3} maxLength={40} placeholder="Admission fee, Library fine…" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
      <div className="form-grid">
        <Field label="Amount (₹)" htmlFor="ch-amt"><Input id="ch-amt" inputMode="decimal" required value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
        <Field label="Due date" htmlFor="ch-due"><Input id="ch-due" type="date" required value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} /></Field>
      </div>
    </Shell>
  );
}

function Collect({ info, onClose, onDone }: FormProps & { info: Info }) {
  const { busy, err, send } = useSend(onDone);
  const [picked, setPicked] = useState(() => new Set(info.open.map((i) => i.id)));
  const total = info.open.filter((i) => picked.has(i.id)).reduce((t, i) => t + i.balancePaise, 0);
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const name = (id: string) => info.family.find((m) => m.id === id)?.name ?? '';
  const toggle = (id: string) => { const next = new Set(picked); if (!next.delete(id)) next.add(id); setPicked(next); setAmount(null); };
  return (
    <Shell title="Collect for the family" id="sf-collect" action="Record & print receipt" busy={busy} err={err} onClose={onClose}
      onSubmit={() => void send(async () => {
        const r = await api<{ batchId: string }>('/fees/collect', { body: { invoiceIds: [...picked], amountPaise: amount === null ? total : rupeesToPaise(amount), method, reference: reference || undefined } });
        void openPdf(`/fees/batches/${r.batchId}/receipt.pdf`);
      }, 'Payment recorded')}>
      <div className="col gap-8">
        {info.open.map((i) => (
          <label key={i.id} className="row gap-8 small">
            <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} />
            <span className="grow">{name(i.studentId)} · {i.periodLabel} <span className="muted">due {fmtDate(i.dueDate, 'short')}</span></span>
            <span className="num bold">{inr(i.balancePaise)}</span>
          </label>
        ))}
      </div>
      <div className="form-grid">
        <Field label="Amount received (₹)" htmlFor="co-amt" hint="Less than the total pays the oldest bills first."><Input id="co-amt" inputMode="decimal" required value={amount ?? String(total / 100)} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Method" htmlFor="co-method"><Select id="co-method" value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI (counter QR)</option><option value="card">Card (POS)</option><option value="cheque">Cheque</option><option value="bank_transfer">Bank transfer</option></Select></Field>
        {method !== 'cash' && <Field label="Reference" className="full" htmlFor="co-ref"><Input id="co-ref" value={reference} onChange={(e) => setReference(e.target.value)} required={['cheque', 'bank_transfer'].includes(method)} /></Field>}
      </div>
    </Shell>
  );
}

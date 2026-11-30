import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, inr, rupeesToPaise } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, SkeletonList, Stat, errorMessage, useConfirm, useToast } from '@/ui';

interface Request { id: string; summary: string; status: string; note: string | null; createdAt: string; requestedByName: string | null; decidedByName: string | null }

export function Approvals() {
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const q = useApi<{ canDecide: boolean; items: Request[] }>(['accounts', 'approvals'], '/approvals/fees', undefined, { staleTime: 0 });
  const d = q.data;
  if (q.error && !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!d) return <SkeletonList />;
  const decide = async (r: Request, approve: boolean) => {
    if (!(await ask({ title: approve ? 'Approve this?' : 'Reject this?', body: r.summary, confirm: approve ? 'Approve' : 'Reject', danger: !approve }))) return;
    try {
      await api(`/approvals/fees/${r.id}`, { body: { approve } });
      toast.ok(approve ? 'Approved and done' : 'Rejected');
      void qc.invalidateQueries({ queryKey: ['accounts'] });
      void qc.invalidateQueries({ queryKey: ['invoices'] });
    } catch (e) { toast.error(e); }
  };
  return (
    <>
      <Alert tone="info">Switch approvals on under Settings → Fees. {d.canDecide ? 'Nothing changes until you approve it.' : 'An administrator decides your requests.'}</Alert>
      <Card pad={false}>
        {d.items.length === 0 ? <Empty title="Nothing is waiting" /> : d.items.map((r) => (
          <div key={r.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow" style={{ minWidth: 200 }}>
              <div className="t">{r.summary}</div>
              <div className="s">{r.requestedByName} · {fmtDateTime(r.createdAt)}{r.decidedByName ? ` · decided by ${r.decidedByName}` : ''}{r.note ? ` · ${r.note}` : ''}</div>
            </div>
            {r.status !== 'pending' ? <Badge tone={r.status === 'approved' ? 'ok' : 'bad'}>{r.status}</Badge>
              : d.canDecide ? <div className="row"><Button size="sm" variant="primary" onClick={() => decide(r, true)}>Approve</Button><Button size="sm" onClick={() => decide(r, false)}>Reject</Button></div>
                : <Badge tone="warn">waiting</Badge>}
          </div>
        ))}
      </Card>
      {dialog}
    </>
  );
}

export function CashClosing({ canClose }: { canClose: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useApi<any>(['accounts', 'closings'], '/accounts/closings', undefined, { staleTime: 0 });
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const d = q.data;
  if (q.error && !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!d) return <SkeletonList />;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/accounts/closings', { body: { countedPaise: rupeesToPaise(counted), note } });
      toast.ok('Day closed');
      setCounted(''); setNote('');
      void qc.invalidateQueries({ queryKey: ['accounts', 'closings'] });
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="grid grid-2">
        <Stat label="Cash you should have today" value={inr(d.expectedPaise)} sub="Cash received, less cash refunded and spent by you" />
        {canClose && (
          <Card title="Count and close the day">
            <form className="col gap-12" onSubmit={submit}>
              {err && <Alert tone="bad">{err}</Alert>}
              <Field label="Cash counted (₹)" htmlFor="cc-amt"><Input id="cc-amt" inputMode="decimal" required value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
              <Field label="Note (who received it, any difference)" htmlFor="cc-note"><Input id="cc-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></Field>
              <Button variant="primary" type="submit" loading={busy}>Close today</Button>
            </form>
          </Card>
        )}
      </div>
      <Card title="Earlier closings" pad={false}>
        {d.items.length === 0 ? <Empty title="None yet" /> : d.items.map((c: any) => (
          <div key={c.id} className="m-item" style={{ cursor: 'default' }}>
            <div className="grow"><div className="t">{fmtDate(c.closingDate)} · {c.userName}</div><div className="s">Expected {inr(c.expectedPaise)}, counted {inr(c.countedPaise)}{c.note ? ` · ${c.note}` : ''}</div></div>
            <Badge tone={c.countedPaise === c.expectedPaise ? 'ok' : 'bad'}>{c.countedPaise === c.expectedPaise ? 'matches' : `${c.countedPaise > c.expectedPaise ? '+' : '−'}${inr(Math.abs(c.countedPaise - c.expectedPaise))}`}</Badge>
          </div>
        ))}
      </Card>
    </>
  );
}

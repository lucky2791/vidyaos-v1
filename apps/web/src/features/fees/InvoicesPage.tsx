import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, FilePlus2, Search, Settings2, TimerReset } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useDebounced, useIsMobile, useSearchState } from '@/lib/hooks';
import { fmtDate, fullName, inr, inrShort, INVOICE_TONE } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Pager, Select, SkeletonList, Stat, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { ClassSelect, useClasses } from '../shared';

const STATUSES = [
  { value: 'open', label: 'Unpaid' }, { value: 'overdue', label: 'Overdue' }, { value: 'partial', label: 'Part paid' },
  { value: 'paid', label: 'Paid' }, { value: '', label: 'All' },
];

export default function InvoicesPage() {
  const { can } = useAuth();
  const mobile = useIsMobile();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useSearchState({ q: '', status: 'open', classId: '', period: '', page: '1' });
  const [q, setQ] = useState(f.q);
  const dq = useDebounced(q);
  useEffect(() => { if (dq !== f.q) setF({ q: dq, page: '1' }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const [generating, setGenerating] = useState(false);
  const page = Number(f.page) || 1;
  const pageSize = mobile ? 30 : 25;
  const params = { ...f, page, pageSize };
  const res = useApi<any>(['invoices', params], '/fees/invoices', params, { keep: true });
  const periods = useApi<string[]>(['fee-periods'], '/fees/periods');
  const items: any[] = res.data?.items ?? [];
  const t = res.data?.totals;

  const runOverdue = async () => {
    try { const r = await api('/fees/run-overdue', { method: 'POST' }); toast.ok(`${r.updated} invoice(s) marked overdue with late fee`); void qc.invalidateQueries({ queryKey: ['invoices'] }); }
    catch (e) { toast.error(e); }
  };

  const statusChips = (
    <div className="chips">{STATUSES.map((s) => <button key={s.value} className="chip" aria-pressed={f.status === s.value} onClick={() => setF({ status: s.value, page: '1' })}>{s.label}</button>)}</div>
  );

  return (
    <Page title={mobile ? 'Fees' : 'Fees & invoices'} sub={!mobile && 'Bill, track and collect school fees'}
      actions={<>
        <Link to="/fees/structure" className="btn"><Settings2 />Fee structure</Link>
        {can('fees.write') && <Button icon={<TimerReset />} onClick={runOverdue}>Apply late fees</Button>}
        {can('fees.write') && <Button variant="primary" icon={<FilePlus2 />} onClick={() => setGenerating(true)}>Generate invoices</Button>}
      </>}
      mobileActions={<Link to="/fees/structure" className="btn btn-ghost btn-icon" aria-label="Fee structure"><Settings2 /></Link>}>
      <div className="stack">
        {t && (
          <div className={mobile ? 'm-kpis' : 'grid grid-3'}>
            {mobile ? (
              <>
                <div className="card"><div className="k">Billed</div><div className="v">{inrShort(t.billedPaise)}</div></div>
                <div className="card"><div className="k">Balance</div><div className="v" style={{ color: 'var(--bad)' }}>{inrShort(t.billedPaise - t.paidPaise)}</div></div>
              </>
            ) : (
              <>
                <Stat label="Billed (filtered)" value={inr(t.billedPaise)} sub={`${res.data.total.toLocaleString('en-IN')} invoices`} />
                <Stat label="Collected" value={inr(t.paidPaise)} sub={t.billedPaise ? `${Math.round((100 * t.paidPaise) / t.billedPaise)}% of billed` : '—'} />
                <Stat label="Balance" value={<span style={{ color: t.billedPaise - t.paidPaise ? 'var(--bad)' : undefined }}>{inr(t.billedPaise - t.paidPaise)}</span>} sub="Includes late fees" />
              </>
            )}
          </div>
        )}
        {mobile && (
          <div className="col gap-12">
            <div className="input-icon"><Search /><Input placeholder="Student, admission or invoice no." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search invoices" /></div>
            {statusChips}
          </div>
        )}
        <Card pad={false}>
          {!mobile && (
            <div className="toolbar">
              <div className="input-icon"><Search /><Input placeholder="Student, admission or invoice no." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search invoices" /></div>
              {statusChips}
              <ClassSelect value={f.classId} onChange={(v) => setF({ classId: v, page: '1' })} />
              <Select value={f.period} onChange={(e) => setF({ period: e.target.value, page: '1' })} aria-label="Period"><option value="">All periods</option>{periods.data?.map((p) => <option key={p}>{p}</option>)}</Select>
            </div>
          )}
          {res.error && !res.data ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : !res.data ? <SkeletonList /> : items.length === 0 ? <Empty title="No invoices match">Change the filters or generate invoices for a new period.</Empty> : mobile ? (
            <div>{items.map((i) => (
              <button key={i.id} className="m-item" onClick={() => navigate(`/fees/invoices/${i.id}`)}>
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="t ellipsis" style={{ display: 'block' }}>{fullName(i)}</span>
                  <span className="s">{i.className}-{i.sectionName} · {i.periodLabel} · due {fmtDate(i.dueDate, 'short')}</span>
                </span>
                <span className="right"><span className="bold num" style={{ display: 'block' }}>{inr(i.totalPaise - i.paidPaise)}</span><Badge tone={INVOICE_TONE[i.status]}>{i.status}</Badge></span>
                <ChevronRight className="chev" />
              </button>
            ))}</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Invoice</th><th>Student</th><th>Class</th><th>Period</th><th>Due date</th><th>Status</th><th className="t-right">Total</th><th className="t-right">Balance</th></tr></thead>
                <tbody>{items.map((i) => (
                  <tr key={i.id} className="clickable" onClick={() => navigate(`/fees/invoices/${i.id}`)}>
                    <td className="mono">{i.number}</td>
                    <td><div className="bold">{fullName(i)}</div><div className="tiny muted mono">{i.admissionNo}</div></td>
                    <td>{i.className}-{i.sectionName}</td><td>{i.periodLabel}</td><td>{fmtDate(i.dueDate)}</td>
                    <td><Badge tone={INVOICE_TONE[i.status]}>{i.status}</Badge></td>
                    <td className="t-right num">{inr(i.totalPaise)}</td>
                    <td className="t-right num bold" style={{ color: i.status === 'overdue' ? 'var(--bad)' : i.totalPaise - i.paidPaise > 0 ? undefined : 'var(--ok)' }}>{inr(i.totalPaise - i.paidPaise)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <Pager page={page} pageSize={pageSize} total={res.data?.total ?? 0} onPage={(p) => setF({ page: String(p) })} />
        </Card>
      </div>
      {generating && <GenerateInvoices onClose={() => setGenerating(false)} />}
    </Page>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function GenerateInvoices({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: classes = [] } = useClasses();
  const next = new Date(); next.setMonth(next.getMonth() + 1);
  const m = next.getMonth();
  const y = next.getFullYear();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const quarterStart = [3, 6, 9, 0].includes(m);
  const [f, setF] = useState({
    periodLabel: `${MONTHS[m]} ${y}`, issueDate: iso(new Date()), dueDate: iso(new Date(y, m, 10)),
    monthly: true, quarterly: quarterStart, annual: m === 3, one_time: false,
  });
  const [classIds, setClassIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ created: number; skipped: number } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const frequencies = (['monthly', 'quarterly', 'annual', 'one_time'] as const).filter((k) => f[k]);
    try {
      const r = await api('/fees/invoices/generate', { body: { periodLabel: f.periodLabel, issueDate: f.issueDate, dueDate: f.dueDate, frequencies, classIds: classIds.length ? classIds : undefined } });
      setResult(r);
      toast.ok(`${r.created} invoices created`);
      void qc.invalidateQueries({ queryKey: ['invoices'] });
      void qc.invalidateQueries({ queryKey: ['fee-periods'] });
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} title="Generate invoices"
      footer={result ? <Button variant="primary" onClick={onClose}>Done</Button> : <><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="gen-form" loading={busy}>Generate</Button></>}>
      {result ? (
        <Alert tone="ok" title={`${result.created} invoices created`}>{result.skipped > 0 && `${result.skipped} students already had an invoice for ${f.periodLabel} and were skipped.`} Parents can see and pay them in the app now.</Alert>
      ) : (
        <form id="gen-form" onSubmit={submit} className="col gap-16">
          {err && <Alert tone="bad">{err}</Alert>}
          <div className="form-grid">
            <Field label="Billing period" className="full" hint="Shown on the invoice, e.g. “Jan 2027” or “Term 2”." htmlFor="g-period"><Input id="g-period" value={f.periodLabel} onChange={(e) => setF({ ...f, periodLabel: e.target.value })} required /></Field>
            <Field label="Issue date" htmlFor="g-issue"><Input id="g-issue" type="date" value={f.issueDate} onChange={(e) => setF({ ...f, issueDate: e.target.value })} required /></Field>
            <Field label="Due date" htmlFor="g-due"><Input id="g-due" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} required /></Field>
          </div>
          <Field label="Fee types to include">
            <div className="row-wrap gap-16">
              {(['monthly', 'quarterly', 'annual', 'one_time'] as const).map((k) => (
                <label key={k} className="check"><input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{k === 'one_time' ? 'One-time' : k[0].toUpperCase() + k.slice(1)}</label>
              ))}
            </div>
          </Field>
          <Field label="Classes" hint={classIds.length ? `${classIds.length} selected` : 'All classes'}>
            <div className="chips" style={{ flexWrap: 'wrap' }}>
              {classes.map((c) => (
                <button type="button" key={c.id} className="chip" aria-pressed={classIds.includes(c.id)} onClick={() => setClassIds((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))}>{c.name}</button>
              ))}
            </div>
          </Field>
        </form>
      )}
    </Modal>
  );
}

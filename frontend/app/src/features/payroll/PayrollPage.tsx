import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api, download, openPdf } from '@/lib/api';
import { inr, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, SkeletonList, Stat, Tabs, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

interface Line { name: string; amountPaise: number }
interface Item {
  userId: string; name: string; designation: string;
  salary: { earnings: Line[]; deductions: Line[]; bankAccount: string; bankIfsc: string } | null;
  status: 'unset' | 'due' | 'final'; payslipId: string | null;
  claims: { id: string; purpose: string; amountPaise: number }[];
  counts: { present: number; absent: number; halfDay: number; late: number; leave: number };
  grossPaise: number; lopDays: number; lopPaise: number; adjustmentPaise: number; note: string; netPaise: number;
}
interface Month { month: string; latesPerDay: number; items: Item[] }
interface Slip { id: string; month: string; grossPaise: number; lopPaise: number; netPaise: number }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const slipPdf = (id: string) => `/payroll/payslips/${id}/pdf`;

export default function PayrollPage() {
  const { can } = useAuth();
  const manage = can('hr.manage');
  const [tab, setTab] = useState<'staff' | 'mine'>('staff');
  return (
    <Page title="Salary" sub={manage ? 'Worked out from attendance, then made final' : 'My salary slips'}>
      <div className="col gap-12">
        {manage && <Tabs value={tab} onChange={setTab} items={[{ value: 'staff', label: 'All staff' }, { value: 'mine', label: 'My slips' }]} />}
        {manage && tab === 'staff' ? <AllStaff /> : <MySlips />}
      </div>
    </Page>
  );
}

function MySlips() {
  const toast = useToast();
  const q = useApi<Slip[]>(['payroll', 'me'], '/payroll/me', undefined, { staleTime: 0 });
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <Card pad={false}>
      {q.data.length === 0 ? <Empty title="No salary slip yet" /> : q.data.map((s) => (
        <div key={s.id} className="m-item">
          <div className="grow"><div className="t">{monthName(s.month)}</div><div className="s">Salary {inr(s.grossPaise)}{s.lopPaise ? ` · cut for absence ${inr(s.lopPaise)}` : ''}</div></div>
          <span className="bold num">{inr(s.netPaise)}</span>
          <Button size="sm" icon={<FileText />} onClick={() => openPdf(slipPdf(s.id)).catch(toast.error)}>Slip</Button>
        </div>
      ))}
    </Card>
  );
}

function AllStaff() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [month, setMonth] = useState(todayLocal().slice(0, 7));
  const [editing, setEditing] = useState<Item | null>(null);
  const [paying, setPaying] = useState<Item | null>(null);
  const q = useApi<Month>(['payroll', month], month ? `/payroll?month=${month}` : null, undefined, { staleTime: 0 });
  const d = q.data;
  const run = async (action: () => Promise<unknown>, done: string) => {
    try { await action(); toast.ok(done); } catch (e) { toast.error(e); }
    await qc.invalidateQueries({ queryKey: ['payroll'] });
  };
  const due = d?.items.filter((i) => i.status === 'due') ?? [];
  const final = d?.items.filter((i) => i.status === 'final') ?? [];
  const sum = (list: Item[]) => list.reduce((t, i) => t + i.netPaise, 0);

  return (
    <>
      <div className="row-wrap">
        <Input type="month" aria-label="Month" value={month} max={todayLocal().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} style={{ width: 180 }} />
        {d && (
          <Select aria-label="Late marks rule" style={{ width: 230 }} value={d.latesPerDay}
            onChange={(e) => run(() => api('/payroll/rules', { method: 'PUT', body: { latesPerDay: Number(e.target.value) } }), 'Rule saved')}>
            <option value={0}>Late costs nothing</option>
            {[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} late = 1 day's pay cut</option>)}
          </Select>
        )}
        <div className="grow" />
        <Button icon={<Download />} disabled={!final.length} onClick={() => download('/payroll/bank.csv', { month }).catch(toast.error)}>Bank list (CSV)</Button>
        <Button variant="primary" disabled={!due.length} onClick={async () => {
          if (await confirm.ask({ title: `Finalise ${monthName(month)}?`, body: `${due.length} salaries, ${inr(sum(due))} in total. Staff can then see their slips.`, confirm: 'Finalise' })) {
            void run(() => api('/payroll/finalise', { method: 'POST', body: { month } }), 'Salaries finalised');
          }
        }}>Finalise all due</Button>
      </div>
      {d && (
        <div className="grid grid-3">
          <Stat label="Still to finalise" value={inr(sum(due))} sub={`${due.length} staff`} />
          <Stat label="Final" value={inr(sum(final))} sub={`${final.length} staff`} />
          <Stat label="Salary not set" value={d.items.filter((i) => i.status === 'unset').length} sub="Set it once for each person" />
        </div>
      )}
      <Alert tone="info">A month's pay is counted as 30 days. Absent days and half days are cut; approved leave and unmarked days are not.</Alert>
      <Card pad={false}>
        {q.error && !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d ? <SkeletonList /> : d.items.map((i) => (
          <div key={i.userId} className="m-item" style={{ flexWrap: 'wrap' }}>
            <div className="grow">
              <div className="t">{i.name}</div>
              <div className="s">
                {i.designation ? `${i.designation} · ` : ''}
                {i.status === 'unset' ? 'Salary not set' : `${inr(i.grossPaise)} · ${i.counts.absent} absent, ${i.counts.halfDay} half, ${i.counts.late} late${i.lopDays ? ` · cut ${inr(i.lopPaise)} (${i.lopDays} days)` : ''}${i.claims.length ? ` · ${i.claims.length} claim` : ''}${i.adjustmentPaise ? ` · ${i.note || 'adjusted'} ${inr(i.adjustmentPaise)}` : ''}`}
              </div>
            </div>
            {i.status !== 'unset' && <span className="bold num">{inr(i.netPaise)}</span>}
            {i.status === 'final' ? (
              <>
                <Badge tone="ok">Final</Badge>
                <Button size="sm" icon={<FileText />} onClick={() => openPdf(slipPdf(i.payslipId!)).catch(toast.error)}>Slip</Button>
                <Button size="sm" variant="ghost" onClick={async () => {
                  if (await confirm.ask({ title: `Reopen ${i.name}'s salary?`, body: 'The slip is removed and the salary is worked out again.', confirm: 'Reopen', danger: true })) {
                    void run(() => api(`/payroll/payslips/${i.payslipId}`, { method: 'DELETE' }), 'Reopened');
                  }
                }}>Reopen</Button>
              </>
            ) : (
              <>
                <Button size="sm" icon={<Pencil />} onClick={() => setEditing(i)}>{i.status === 'unset' ? 'Set salary' : 'Salary'}</Button>
                {i.status === 'due' && <Button size="sm" variant="primary" onClick={() => setPaying(i)}>Finalise</Button>}
              </>
            )}
          </div>
        ))}
      </Card>
      {editing && <SalaryForm item={editing} onClose={() => setEditing(null)} />}
      {paying && <FinaliseForm item={paying} month={month} onClose={() => setPaying(null)} />}
      {confirm.dialog}
    </>
  );
}

type Typed = { name: string; amount: string };
const typed = (lines: Line[]) => lines.map((l) => ({ name: l.name, amount: String(l.amountPaise / 100) }));
const filled = (lines: Typed[]) => lines.filter((l) => l.name.trim() && l.amount !== '').map((l) => ({ name: l.name.trim(), amountPaise: Math.round(Number(l.amount) * 100) }));

function Lines({ title, lines, onChange }: { title: string; lines: Typed[]; onChange: (l: Typed[]) => void }) {
  const patch = (i: number, p: Partial<Typed>) => onChange(lines.map((x, k) => (k === i ? { ...x, ...p } : x)));
  return (
    <Field label={title}>
      <div className="col gap-12">
        {lines.map((l, i) => (
          <div key={i} className="row" style={{ gap: 8 }}>
            <Input aria-label={`${title} ${i + 1} name`} placeholder="Name" value={l.name} maxLength={30} onChange={(e) => patch(i, { name: e.target.value })} />
            <Input aria-label={`${title} ${i + 1} amount`} type="number" min={0} step="1" placeholder="₹ per month" value={l.amount} onChange={(e) => patch(i, { amount: e.target.value })} />
            <Button variant="ghost" iconOnly aria-label={`Remove ${title} ${i + 1}`} icon={<Trash2 />} onClick={() => onChange(lines.filter((_, k) => k !== i))} />
          </div>
        ))}
        {lines.length < 10 && <Button size="sm" icon={<Plus />} onClick={() => onChange([...lines, { name: '', amount: '' }])}>Add</Button>}
      </div>
    </Field>
  );
}

function SalaryForm({ item, onClose }: { item: Item; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [earnings, setEarnings] = useState<Typed[]>(item.salary ? typed(item.salary.earnings) : [{ name: 'Basic', amount: '' }, { name: 'HRA', amount: '' }]);
  const [deductions, setDeductions] = useState<Typed[]>(item.salary ? typed(item.salary.deductions) : []);
  const [account, setAccount] = useState(item.salary?.bankAccount ?? '');
  const [ifsc, setIfsc] = useState(item.salary?.bankIfsc ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!filled(earnings).length) { setErr('Write at least one earning, such as Basic.'); return; }
    setBusy(true);
    try {
      await api(`/payroll/salaries/${item.userId}`, { method: 'PUT', body: { earnings: filled(earnings), deductions: filled(deductions), bankAccount: account, bankIfsc: ifsc } });
      toast.ok('Salary saved');
      await qc.invalidateQueries({ queryKey: ['payroll'] });
      onClose();
    } catch (x) { setErr(errorMessage(x)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`Salary of ${item.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="salary-form" loading={busy}>Save</Button></>}>
      <form id="salary-form" className="col gap-12" onSubmit={save}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Lines title="Earnings each month" lines={earnings} onChange={setEarnings} />
        <Lines title="Fixed deductions (PF, ESI, TDS)" lines={deductions} onChange={setDeductions} />
        <Field label="Bank account number" htmlFor="s-acc"><Input id="s-acc" value={account} maxLength={30} onChange={(e) => setAccount(e.target.value)} /></Field>
        <Field label="IFSC" htmlFor="s-ifsc"><Input id="s-ifsc" value={ifsc} maxLength={15} onChange={(e) => setIfsc(e.target.value.toUpperCase())} /></Field>
      </form>
    </Modal>
  );
}

function FinaliseForm({ item, month, onClose }: { item: Item; month: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [extra, setExtra] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const adjustmentPaise = Math.round(Number(extra || 0) * 100);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/payroll/finalise', { method: 'POST', body: { month, userId: item.userId, adjustmentPaise, note } });
      toast.ok('Salary finalised');
      await qc.invalidateQueries({ queryKey: ['payroll'] });
      onClose();
    } catch (x) { setErr(errorMessage(x)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`${item.name} · ${monthName(month)}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="final-form" loading={busy}>Finalise {inr(Math.max(0, item.netPaise + adjustmentPaise))}</Button></>}>
      <form id="final-form" className="col gap-12" onSubmit={save}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Extra or less this month (₹)" hint="Bonus as a plus, advance recovery as a minus." htmlFor="f-extra"><Input id="f-extra" type="number" step="1" value={extra} onChange={(e) => setExtra(e.target.value)} /></Field>
        <Field label="Reason" htmlFor="f-note"><Input id="f-note" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}

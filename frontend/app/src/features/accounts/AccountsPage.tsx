import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Download, Plus } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api, download } from '@/lib/api';
import { useSearchState } from '@/lib/hooks';
import { fmtDate, fullName, inr, METHOD_LABEL, rupeesToPaise, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, SkeletonList, Stat, Tabs, errorMessage, useToast } from '@/ui';
import { DataTable, type Column } from '@/ui/DataTable';
import { Page } from '@/layout/Shell';
import { ClassSelect } from '../shared';
import { Approvals, CashClosing } from './Controls';

type Tab = 'daybook' | 'entries' | 'statement' | 'heads' | 'ageing' | 'registers' | 'cash' | 'approvals';
type FP = { f: Record<string, string>; setF: (p: Record<string, string>) => void };
type Row = Record<string, any>;

export default function AccountsPage() {
  const { can } = useAuth();
  const [f, setF] = useSearchState({ tab: 'daybook', from: '', to: '', classId: '', studentId: '' });
  const tabs: { value: Tab; label: string }[] = can('reports.read')
    ? [{ value: 'daybook', label: 'Day book' }, { value: 'entries', label: 'Income & expense' }, { value: 'statement', label: 'Fee statement' },
      { value: 'heads', label: 'Fee heads' }, { value: 'ageing', label: 'Dues by age' }, { value: 'registers', label: 'Registers' }]
    : [{ value: 'entries', label: 'Income & expense' }];
  if (can('fees.collect') || can('reports.read')) tabs.push({ value: 'cash', label: 'Cash closing' });
  if (can('fees.write') || can('settings.write')) tabs.push({ value: 'approvals', label: 'Approvals' });
  const tab = (tabs.find((t) => t.value === f.tab)?.value ?? tabs[0]!.value) as Tab;
  return (
    <Page title="Accounts" sub="Day book, expenses, statements and registers">
      <div className="stack">
        <Tabs value={tab} onChange={(v) => setF({ tab: v })} items={tabs} />
        {tab === 'daybook' && <DayBook f={f} setF={setF} />}
        {tab === 'entries' && <Entries f={f} setF={setF} />}
        {tab === 'statement' && <Statement f={f} setF={setF} />}
        {tab === 'heads' && <Heads f={f} setF={setF} />}
        {tab === 'ageing' && <Ageing f={f} setF={setF} />}
        {tab === 'registers' && <Registers f={f} setF={setF} />}
        {tab === 'cash' && <CashClosing canClose={can('fees.collect')} />}
        {tab === 'approvals' && <Approvals />}
      </div>
    </Page>
  );
}

/** The date boxes and CSV button above a report. Empty dates mean this month. */
function Bar({ f, setF, data, path, query, dates = true, children }: FP & { data?: Row; path: string; query: Record<string, string>; dates?: boolean; children?: ReactNode }) {
  const toast = useToast();
  return (
    <div className="row-wrap">
      {dates && <>
        <Input type="date" aria-label="From" value={f.from || data?.from || ''} onChange={(e) => setF({ from: e.target.value })} style={{ width: 170 }} />
        <Input type="date" aria-label="To" value={f.to || data?.to || ''} onChange={(e) => setF({ to: e.target.value })} style={{ width: 170 }} />
      </>}
      {children}
      <div className="grow" />
      <Button icon={<Download />} onClick={() => download(path, { ...query, format: 'csv' }).then(() => toast.ok('Report downloaded'), toast.error)}>Export CSV</Button>
    </div>
  );
}

function useReport(path: string, query: Record<string, string>) {
  return useApi<any>(['accounts', path, query], path, query, { keep: true, staleTime: 0 });
}

function Table({ q, id, title, rows, columns, empty }: { q: { error: unknown; data?: unknown; refetch: () => unknown }; id: string; title: string; rows: Row[]; columns: Column<Row>[]; empty: string }) {
  return (
    <Card pad={false}>
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : rows.length === 0 ? <Empty title={empty} />
        : <div style={{ overflowX: 'auto' }}><DataTable id={id} title={title} rows={rows} rowKey={(r) => r.key} columns={columns} exportable={{ fileName: id }} /></div>}
    </Card>
  );
}

const keyed = (rows: Row[] | undefined) => (rows ?? []).map((r, i) => ({ ...r, key: String(i) }));
const text = (key: string, header: string, get: (r: Row) => string, required = false): Column<Row> => ({ key, header, required, value: get, sortBy: get, cell: get });
const money = (key: string, header: string, get: (r: Row) => number): Column<Row> => ({ key, header, align: 'right', value: (r) => get(r) / 100, sortBy: get, cell: (r) => (get(r) ? inr(get(r)) : '—') });
const method = (m: string) => METHOD_LABEL[m] ?? m;

function Totals({ title, rows, name = (n: string) => n }: { title: string; rows: Row[]; name?: (n: string) => string }) {
  return (
    <Card title={title} pad={false}>
      {rows.length === 0 ? <Empty title="Nothing" /> : (
        <table className="table">
          <thead><tr><th /><th className="t-right">In</th><th className="t-right">Out</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.name}><td>{name(r.name)}</td><td className="t-right num">{inr(r.inPaise)}</td><td className="t-right num">{inr(r.outPaise)}</td></tr>)}</tbody>
        </table>
      )}
    </Card>
  );
}

function DayBook({ f, setF }: FP) {
  const query = { from: f.from, to: f.to || f.from };
  // With no dates chosen the book shows today.
  const asked = f.from || f.to ? query : { from: todayLocal(), to: todayLocal() };
  const q = useReport('/reports/day-book', asked);
  const d = q.data;
  return (
    <>
      <Bar f={f} setF={setF} data={d} path="/reports/day-book" query={asked} />
      {d && <>
        <div className="grid grid-3">
          <Stat label="Money in" value={inr(d.total.inPaise)} />
          <Stat label="Money out" value={inr(d.total.outPaise)} />
          <Stat label="Net" value={<span style={{ color: d.total.netPaise < 0 ? 'var(--bad)' : undefined }}>{inr(d.total.netPaise)}</span>} />
        </div>
        <div className="grid grid-2">
          <Totals title="By payment method" rows={d.byMethod} name={method} />
          <Totals title="By person" rows={d.byPerson} />
        </div>
      </>}
      <Table q={q} id="day-book" title="Day book" empty="No money moved on these dates" rows={keyed(d?.items)} columns={[
        text('date', 'Date', (r) => fmtDate(r.date)), text('type', 'Entry', (r) => r.type), text('voucher', 'Voucher', (r) => r.voucherNo, true),
        text('party', 'Party', (r) => r.party), text('ledger', 'Ledger', (r) => r.ledger), text('method', 'Method', (r) => method(r.method)),
        text('narration', 'Details', (r) => r.narration), text('by', 'By', (r) => r.by),
        money('in', 'In', (r) => r.inPaise), money('out', 'Out', (r) => r.outPaise),
      ]} />
    </>
  );
}

function Entries({ f, setF }: FP) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [cancelling, setCancelling] = useState<Row | null>(null);
  const query = { from: f.from, to: f.to };
  const q = useReport('/accounts/entries', query);
  const d = q.data;
  const done = (message: string) => { setAdding(false); setCancelling(null); toast.ok(message); void qc.invalidateQueries({ queryKey: ['accounts'] }); };
  return (
    <>
      <Bar f={f} setF={setF} data={d} path="/accounts/entries" query={query}>
        {can('fees.write') && <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Add entry</Button>}
      </Bar>
      <Alert tone="info">Salaries, bills and other money that is not a student's fee. Fee payments come into the day book by themselves.</Alert>
      {d && <div className="grid grid-2"><Stat label="Other income" value={inr(d.incomePaise)} /><Stat label="Expenses" value={inr(d.expensePaise)} /></div>}
      <Table q={q} id="entries" title="Income and expenses" empty="No entries on these dates" rows={keyed(d?.items)} columns={[
        text('date', 'Date', (r) => fmtDate(r.entryDate)), text('voucher', 'Voucher', (r) => r.voucherNo, true), text('category', 'Category', (r) => r.category),
        text('party', 'Paid to / from', (r) => r.party), text('method', 'Method', (r) => method(r.method)), text('ref', 'Reference', (r) => r.reference ?? ''),
        money('income', 'Income', (r) => (r.kind === 'income' && !r.cancelledAt ? r.amountPaise : 0)),
        money('expense', 'Expense', (r) => (r.kind === 'expense' && !r.cancelledAt ? r.amountPaise : 0)),
        {
          key: 'state', header: '', value: (r) => (r.cancelledAt ? 'cancelled' : ''),
          cell: (r) => r.cancelledAt ? <Badge tone="bad">cancelled</Badge> : can('fees.write') ? <Button size="sm" variant="ghost" onClick={() => setCancelling(r)}>Cancel</Button> : null,
        },
      ]} />
      {adding && <EntryForm categories={d?.categories ?? []} onClose={() => setAdding(false)} onSaved={() => done('Entry saved')} />}
      {cancelling && <CancelEntry entry={cancelling} onClose={() => setCancelling(null)} onSaved={() => done('Entry cancelled')} />}
    </>
  );
}

function useSave(onSaved: () => void) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (path: string, body: unknown) => {
    setBusy(true); setErr(null);
    try { await api(path, { body }); onSaved(); } catch (e) { setErr(errorMessage(e)); setBusy(false); }
  };
  return { busy, err, save };
}

const SUGGESTED = { expense: ['Salary', 'Rent', 'Electricity', 'Stationery', 'Maintenance', 'Transport', 'Events'], income: ['Donation', 'Admission form', 'Books and uniform', 'Hall rent', 'Interest'] };

function EntryForm({ categories, onClose, onSaved }: { categories: { kind: string; category: string }[]; onClose: () => void; onSaved: () => void }) {
  const { busy, err, save } = useSave(onSaved);
  const [v, setV] = useState({ kind: 'expense' as 'expense' | 'income', entryDate: todayLocal(), category: '', amount: '', method: 'cash', party: '', reference: '', note: '' });
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [key]: e.target.value });
  const options = [...new Set([...categories.filter((c) => c.kind === v.kind).map((c) => c.category), ...SUGGESTED[v.kind]])];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save('/accounts/entries', {
      kind: v.kind, entryDate: v.entryDate, category: v.category, amountPaise: rupeesToPaise(v.amount), method: v.method,
      party: v.party, reference: v.reference || undefined, note: v.note || undefined,
    });
  };
  return (
    <Modal open onClose={onClose} title="Add income or expense" footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="entry-form" loading={busy}>Save</Button></>}>
      <form id="entry-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <div className="form-grid">
          <Field label="Type" htmlFor="en-kind"><Select id="en-kind" value={v.kind} onChange={set('kind')}><option value="expense">Expense</option><option value="income">Income</option></Select></Field>
          <Field label="Date" htmlFor="en-date"><Input id="en-date" type="date" max={todayLocal()} required value={v.entryDate} onChange={set('entryDate')} /></Field>
          <Field label="Category" htmlFor="en-cat"><Input id="en-cat" list="en-cats" required minLength={2} value={v.category} onChange={set('category')} /></Field>
          <datalist id="en-cats">{options.map((c) => <option key={c} value={c} />)}</datalist>
          <Field label="Amount (₹)" htmlFor="en-amt"><Input id="en-amt" inputMode="decimal" required value={v.amount} onChange={set('amount')} /></Field>
          <Field label="Method" htmlFor="en-method"><Select id="en-method" value={v.method} onChange={set('method')}>{['cash', 'bank_transfer', 'cheque', 'upi', 'card'].map((m) => <option key={m} value={m}>{method(m)}</option>)}</Select></Field>
          <Field label={v.kind === 'expense' ? 'Paid to' : 'Received from'} htmlFor="en-party"><Input id="en-party" value={v.party} onChange={set('party')} /></Field>
          <Field label="Reference (optional)" htmlFor="en-ref"><Input id="en-ref" value={v.reference} onChange={set('reference')} /></Field>
          <Field label="Note (optional)" htmlFor="en-note"><Input id="en-note" value={v.note} onChange={set('note')} /></Field>
        </div>
      </form>
    </Modal>
  );
}

function CancelEntry({ entry, onClose, onSaved }: { entry: Row; onClose: () => void; onSaved: () => void }) {
  const { busy, err, save } = useSave(onSaved);
  const [reason, setReason] = useState('');
  return (
    <Modal open onClose={onClose} title={`Cancel ${entry.voucherNo}`} footer={<><Button onClick={onClose}>Keep it</Button><Button variant="danger" type="submit" form="entry-cancel" loading={busy}>Cancel entry</Button></>}>
      <form id="entry-cancel" className="col gap-12" onSubmit={(e) => { e.preventDefault(); void save(`/accounts/entries/${entry.id}/cancel`, { reason }); }}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Reason" htmlFor="ec-reason"><Input id="ec-reason" required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}

function Statement({ f, setF }: FP) {
  const [search, setSearch] = useState('');
  const found = useApi<any>(['accounts-students', search], search.trim().length >= 2 ? '/students' : null, { search: search.trim(), pageSize: 6 }, { staleTime: 0 });
  const query = { studentId: f.studentId };
  const q = useApi<any>(['accounts', 'statement', query], f.studentId ? '/reports/student-ledger' : null, query, { staleTime: 0 });
  const d = f.studentId ? q.data : undefined;
  return (
    <>
      <Field label="Student" htmlFor="st-search" hint="Type a name or admission number.">
        <Input id="st-search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </Field>
      {search.trim().length >= 2 && found.data && (
        <Card pad={false}>
          {found.data.items.length === 0 ? <Empty title="No student found" /> : found.data.items.map((s: Row) => (
            <button key={s.id} type="button" className="m-item" style={{ width: '100%', textAlign: 'left' }} onClick={() => { setF({ studentId: s.id }); setSearch(''); }}>
              <span className="grow"><span className="t" style={{ display: 'block' }}>{fullName(s as any)}</span><span className="s">{s.admissionNo}</span></span>
            </button>
          ))}
        </Card>
      )}
      {!f.studentId ? <Empty title="Choose a student" /> : <>
        <Bar f={f} setF={setF} path="/reports/student-ledger" query={query} dates={false}>
          {d && <Link to={`/students/${d.student.id}`} className="bold">{fullName(d.student)} · {d.student.className}-{d.student.sectionName}</Link>}
        </Bar>
        {d && <div className="grid grid-3">
          <Stat label="Billed" value={inr(d.debitPaise)} sub="Including late fees and reversals" />
          <Stat label="Paid and conceded" value={inr(d.creditPaise)} />
          <Stat label="Balance" value={<span style={{ color: d.balancePaise > 0 ? 'var(--bad)' : 'var(--ok)' }}>{inr(d.balancePaise)}</span>} />
        </div>}
        <Table q={q} id="fee-statement" title="Fee statement" empty="No bills yet" rows={keyed(d?.items)} columns={[
          text('date', 'Date', (r) => fmtDate(r.date)), text('particulars', 'Particulars', (r) => r.particulars, true), text('ref', 'Reference', (r) => r.ref),
          money('debit', 'Billed', (r) => r.debitPaise), money('credit', 'Credited', (r) => r.creditPaise),
          { key: 'balance', header: 'Balance', align: 'right', value: (r) => r.balancePaise / 100, cell: (r) => inr(r.balancePaise) },
        ]} />
      </>}
    </>
  );
}

function Heads({ f, setF }: FP) {
  const query = { from: f.from, to: f.to };
  const q = useReport('/reports/fee-heads', query);
  const d = q.data;
  return (
    <>
      <Bar f={f} setF={setF} data={d} path="/reports/fee-heads" query={query} />
      <p className="tiny muted">For bills issued between these dates. A part payment is not split between heads.</p>
      {d && <div className="grid grid-4">
        <Stat label="Billed" value={inr(d.billedPaise)} sub={`+ ${inr(d.lateFeePaise)} late fees`} />
        <Stat label="Concessions" value={inr(d.discountPaise)} />
        <Stat label="Paid" value={inr(d.paidPaise)} />
        <Stat label="Still owed" value={inr(d.balancePaise)} />
      </div>}
      <Table q={q} id="fee-heads" title="Billed by fee head" empty="No bills issued on these dates" rows={keyed(d?.items)} columns={[
        text('head', 'Fee head', (r) => r.head, true),
        { key: 'invoices', header: 'Bills', align: 'right', value: (r) => r.invoices, sortBy: (r) => r.invoices, cell: (r) => r.invoices },
        money('billed', 'Billed', (r) => r.billedPaise),
      ]} />
    </>
  );
}

function Ageing({ f, setF }: FP) {
  const query = { classId: f.classId };
  const q = useReport('/reports/ageing', query);
  const d = q.data;
  return (
    <>
      <Bar f={f} setF={setF} path="/reports/ageing" query={query} dates={false}>
        <div style={{ width: 200 }}><ClassSelect value={f.classId} onChange={(v) => setF({ classId: v })} /></div>
      </Bar>
      {d && <div className="grid grid-3">
        <Stat label="All unpaid fees" value={inr(d.total.totalPaise)} />
        <Stat label="Not yet due" value={inr(d.total.notDuePaise)} />
        <Stat label="Over 90 days late" value={<span style={{ color: d.total.olderPaise ? 'var(--bad)' : undefined }}>{inr(d.total.olderPaise)}</span>} />
      </div>}
      <Table q={q} id="dues-by-age" title="Dues by age" empty="Nothing is unpaid" rows={keyed(d?.items)} columns={[
        text('class', 'Class', (r) => r.className, true),
        { key: 'students', header: 'Students', align: 'right', value: (r) => r.students, sortBy: (r) => r.students, cell: (r) => r.students },
        money('notDue', 'Not yet due', (r) => r.notDuePaise), money('d30', '1–30 days', (r) => r.d30Paise), money('d60', '31–60 days', (r) => r.d60Paise),
        money('d90', '61–90 days', (r) => r.d90Paise), money('older', 'Over 90', (r) => r.olderPaise), money('total', 'Total', (r) => r.totalPaise),
      ]} />
    </>
  );
}

function Registers({ f, setF }: FP) {
  const query = { from: f.from, to: f.to };
  const q = useReport('/reports/adjustments', query);
  const d = q.data;
  return (
    <>
      <Bar f={f} setF={setF} data={d} path="/reports/adjustments" query={query} />
      <p className="tiny muted">Concessions, late fees and cancelled bills go by the bill's date; reversed payments by the day they were reversed.</p>
      {d && <div className="grid grid-4">{d.totals.map((t: Row) => <Stat key={t.kind} label={t.kind} value={inr(t.amountPaise)} sub={`${t.count} entries`} />)}</div>}
      <Table q={q} id="registers" title="Registers" empty="Nothing on these dates" rows={keyed(d?.items)} columns={[
        text('date', 'Date', (r) => fmtDate(r.date)), text('kind', 'Type', (r) => r.kind), text('ref', 'Reference', (r) => r.ref, true),
        text('student', 'Student', (r) => `${r.student} (${r.admissionNo})`), money('amount', 'Amount', (r) => r.amountPaise),
        text('reason', 'Reason', (r) => r.reason), text('by', 'By', (r) => r.by),
      ]} />
    </>
  );
}

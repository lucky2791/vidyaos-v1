import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, Plus, Search } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { fmtDate, fullName, inr, rupeesToPaise } from '@/lib/format';
import { Alert, Avatar, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Pager, Segmented, SkeletonList, Stat, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { ChildSwitcher, useChild } from '../parent/common';

interface Loan {
  id: string; title: string; author: string; accessionNo: string; issuedOn: string; dueOn: string; returnedOn: string | null;
  renewals: number; finePaise: number; fineStatus: string; overdueDays: number; canRenew: boolean;
}
interface Summary { limit: number; out: Loan[]; history: Loan[]; readThisYear: number; finesPaise: number }

const dueBadge = (l: Loan) => (l.overdueDays > 0
  ? <Badge tone="bad">Overdue {l.overdueDays} {l.overdueDays === 1 ? 'day' : 'days'}{l.finePaise ? ` · fine ${inr(l.finePaise)}` : ''}</Badge>
  : <Badge tone="ok">Due {fmtDate(l.dueOn, 'short')}</Badge>);

function LoanRow({ loan, children }: { loan: Loan; children?: React.ReactNode }) {
  return (
    <div className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
      <span className="m-icon"><BookOpen /></span>
      <div className="grow" style={{ minWidth: 180 }}>
        <div className="t">{loan.title}</div>
        <div className="s">{loan.author || loan.accessionNo}</div>
        <div className="row-wrap mt-4" style={{ gap: 6 }}>{loan.returnedOn ? <span className="tiny muted">Returned {fmtDate(loan.returnedOn, 'short')}</span> : dueBadge(loan)}</div>
      </div>
      {children}
    </div>
  );
}

export default function LibraryPage() {
  const { isParent } = useAuth();
  return isParent ? <ParentLibrary /> : <StaffLibrary />;
}

function ParentLibrary() {
  const { kids, child, select } = useChild();
  const qc = useQueryClient();
  const toast = useToast();
  const [busyId, setBusyId] = useState('');
  const q = useApi<Summary>(['library', 'child', child?.id], child ? `/parent/children/${child.id}/library` : null, undefined, { staleTime: 0 });

  const renew = async (l: Loan) => {
    if (!child) return;
    setBusyId(l.id);
    try {
      await api(`/parent/children/${child.id}/library/${l.id}/renew`, { method: 'POST' });
      toast.ok(`${l.title} renewed`);
    } catch (e) { toast.error(e); } finally { setBusyId(''); void qc.invalidateQueries({ queryKey: ['library'] }); }
  };

  return (
    <Page title="Library" sub={child ? `${child.firstName} · ${child.className}-${child.sectionName}` : ' '} back>
      <div className="col gap-12">
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : (
          <>
            <div className="grid-3">
              <Stat label="Borrowed" value={`${q.data.out.length} of ${q.data.limit}`} />
              <Stat label="Read this year" value={q.data.readThisYear} />
              <Stat label="Fines" value={inr(q.data.finesPaise)} />
            </div>
            {q.data.finesPaise > 0 && <Alert tone="warn">A fine of {inr(q.data.finesPaise)} is pending. Please pay it at the school library.</Alert>}
            <Card title="Borrowed books" pad={false}>
              {q.data.out.length === 0 ? <Empty icon={<BookOpen />} title="No books borrowed">Books issued by the library appear here.</Empty>
                : q.data.out.map((l) => (
                  <LoanRow key={l.id} loan={l}>
                    {l.canRenew && <Button size="sm" loading={busyId === l.id} onClick={() => renew(l)}>Renew</Button>}
                  </LoanRow>
                ))}
            </Card>
            {q.data.history.length > 0 && <Card title="Returned recently" pad={false}>{q.data.history.map((l) => <LoanRow key={l.id} loan={l} />)}</Card>}
          </>
        )}
      </div>
    </Page>
  );
}

function StaffLibrary() {
  const [tab, setTab] = useState<'desk' | 'overdue' | 'books' | 'audit'>('desk');
  return (
    <Page title="Library">
      <div className="col gap-12">
        <div className="row-wrap"><Segmented value={tab} onChange={setTab} ariaLabel="Library section" items={[{ value: 'desk', label: 'Desk' }, { value: 'overdue', label: 'Overdue' }, { value: 'books', label: 'Catalogue' }, { value: 'audit', label: 'Stock audit' }]} /></div>
        {tab === 'desk' ? <Desk /> : tab === 'overdue' ? <Overdue /> : tab === 'audit' ? <Audit /> : <Books />}
      </div>
    </Page>
  );
}

function Desk() {
  const [text, setText] = useState('');
  const dq = useDebounced(text, 300);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const found = useApi<{ items: any[] }>(['library', 'find', dq], dq.length >= 2 ? '/students' : null, { q: dq, pageSize: 8 });

  return (
    <div className="col gap-12">
      <Card>
        <div className="input-icon"><Search /><Input placeholder="Find a student by name or admission no." value={text} onChange={(e) => { setText(e.target.value); setPicked(null); }} aria-label="Find student" /></div>
        {!picked && found.data?.items.map((s) => (
          <button key={s.id} className="m-item" onClick={() => { setPicked({ id: s.id, name: fullName(s) }); setText(fullName(s)); }}>
            <Avatar name={fullName(s)} /><span className="grow"><span className="t">{fullName(s)}</span><span className="s"> {s.className}-{s.sectionName} · Roll {s.rollNo ?? '—'}</span></span>
          </button>
        ))}
      </Card>
      {picked ? <Member studentId={picked.id} /> : <Empty icon={<BookOpen />} title="Find a student">Search to issue books, take them back and settle fines.</Empty>}
    </div>
  );
}

function Member({ studentId }: { studentId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [no, setNo] = useState('');
  const [busyId, setBusyId] = useState('');
  const q = useApi<{ student: { firstName: string; lastName: string; sectionLabel: string } } & Summary>(['library', 'member', studentId], `/library/members/${studentId}`, undefined, { staleTime: 0 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['library'] }); };

  const run = async (key: string, path: string, body: unknown, done: string) => {
    setBusyId(key);
    try { await api(path, { body: body ?? {} }); toast.ok(done); setNo(''); } catch (e) { toast.error(e); } finally { setBusyId(''); refresh(); }
  };
  const issue = (e: FormEvent) => { e.preventDefault(); if (no.trim()) void run('issue', '/library/loans', { studentId, accessionNo: no.trim() }, 'Book issued'); };

  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  const d = q.data;
  const unpaid = d.history.filter((l) => l.fineStatus === 'due');
  return (
    <div className="col gap-12">
      <div className="grid-3">
        <Stat label="Out" value={`${d.out.length} of ${d.limit}`} />
        <Stat label="Read this year" value={d.readThisYear} />
        <Stat label="Fines" value={inr(d.finesPaise)} />
      </div>
      <Card title={`Issue a book to ${d.student.firstName}`}>
        <form className="row" onSubmit={issue}>
          <Input className="grow" placeholder="Copy number, e.g. LIB-00012" value={no} onChange={(e) => setNo(e.target.value)} aria-label="Copy number" />
          <Button variant="primary" type="submit" loading={busyId === 'issue'}>Issue</Button>
        </form>
      </Card>
      <Card title="Books out" pad={false}>
        {d.out.length === 0 ? <Empty icon={<BookOpen />} title="Nothing borrowed" /> : d.out.map((l) => (
          <LoanRow key={l.id} loan={l}><Button size="sm" loading={busyId === l.id} onClick={() => run(l.id, `/library/loans/${l.id}/return`, null, 'Book returned')}>Take back</Button></LoanRow>
        ))}
      </Card>
      {unpaid.length > 0 && (
        <Card title="Fines to settle" pad={false}>
          {unpaid.map((l) => (
            <LoanRow key={l.id} loan={l}>
              <div className="row">
                <Button size="sm" disabled={!!busyId} onClick={() => run(l.id + 'w', `/library/loans/${l.id}/fine`, { action: 'waive' }, 'Fine waived')}>Waive</Button>
                <Button size="sm" variant="primary" disabled={!!busyId} onClick={() => run(l.id + 'c', `/library/loans/${l.id}/fine`, { action: 'collect' }, 'Fine collected')}>Collect {inr(l.finePaise)}</Button>
              </div>
            </LoanRow>
          ))}
        </Card>
      )}
    </div>
  );
}

function Overdue() {
  const [page, setPage] = useState(1);
  const params = { page, pageSize: 25 };
  const q = useApi<{ items: (Loan & { firstName: string; lastName: string; sectionLabel: string })[]; total: number; finesPaise: number }>(['library', 'overdue', params], '/library/overdue', params, { keep: true, staleTime: 0 });
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <Card title={`${q.data.total} overdue · ${inr(q.data.finesPaise)} in fines`} pad={false}>
      {q.data.items.length === 0 ? <Empty icon={<BookOpen />} title="No overdue books" />
        : q.data.items.map((l) => <LoanRow key={l.id} loan={{ ...l, author: `${fullName(l)} · ${l.sectionLabel}` }} />)}
      <Pager page={page} pageSize={25} total={q.data.total} onPage={setPage} />
    </Card>
  );
}

function Books() {
  const [text, setText] = useState('');
  const dq = useDebounced(text, 300);
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const params = { q: dq, page, pageSize: 25 };
  const q = useApi<{ items: { id: string; title: string; author: string; shelf: string; copies: number; available: number }[]; total: number }>(['library', 'books', params], '/library/books', params, { keep: true, staleTime: 0 });
  return (
    <>
      <Card pad={false}>
        <div className="toolbar">
          <div className="input-icon grow"><Search /><Input placeholder="Title, author or ISBN" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} aria-label="Search books" /></div>
          <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Add book</Button>
        </div>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList />
          : q.data.items.length === 0 ? <Empty icon={<BookOpen />} title="No books yet">Add the first book to start the catalogue.</Empty>
          : q.data.items.map((b) => (
            <div key={b.id} className="m-item" style={{ cursor: 'default' }}>
              <span className="m-icon"><BookOpen /></span>
              <div className="grow"><div className="t">{b.title}</div><div className="s">{[b.author, b.shelf && `Shelf ${b.shelf}`].filter(Boolean).join(' · ')}</div></div>
              <Badge tone={b.available ? 'ok' : 'warn'}>{b.available} of {b.copies} in</Badge>
            </div>
          ))}
        <Pager page={page} pageSize={25} total={q.data?.total ?? 0} onPage={setPage} />
      </Card>
      {adding && <BookForm onClose={() => setAdding(false)} />}
    </>
  );
}

function BookForm({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ title: '', author: '', shelf: '', isbn: '', price: '', copies: '1' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [existing, setExisting] = useState<{ id: string; title: string; copies: number } | null>(null);
  const lookup = async () => {
    const isbn = f.isbn.replace(/[\s-]/g, '');
    if (isbn.length < 5) { setExisting(null); return; }
    try { setExisting((await api<{ book: { id: string; title: string; copies: number } | null }>(`/library/books/isbn/${encodeURIComponent(isbn)}`)).book); } catch { setExisting(null); }
  };
  const addCopies = async () => {
    if (!existing) return;
    setBusy(true); setErr(null);
    try {
      const r = await api<{ accessionNos: string[] }>(`/library/books/${existing.id}/copies`, { body: { copies: Number(f.copies) || 1 } });
      toast.ok(`Copies added: ${r.accessionNos.join(', ')}`);
      void qc.invalidateQueries({ queryKey: ['library'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (existing) { void addCopies(); return; }
    setBusy(true); setErr(null);
    try {
      const r = await api<{ accessionNos: string[] }>('/library/books', {
        body: { title: f.title, author: f.author, shelf: f.shelf, isbn: f.isbn || undefined, pricePaise: f.price ? rupeesToPaise(f.price) : 0, copies: Number(f.copies) || 1 },
      });
      toast.ok(`Added. Copy numbers: ${r.accessionNos.join(', ')}`);
      void qc.invalidateQueries({ queryKey: ['library'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Add book"
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="book-form" loading={busy}>{existing ? 'Add copies' : 'Add book'}</Button></>}>
      <form id="book-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="ISBN (scan or type)" htmlFor="b-isbn"><Input id="b-isbn" value={f.isbn} maxLength={20} autoFocus onChange={(e) => setF({ ...f, isbn: e.target.value })} onBlur={() => void lookup()} /></Field>
        {existing && <Alert tone="info" title="Already in the catalogue">{existing.title} has {existing.copies} {existing.copies === 1 ? 'copy' : 'copies'}. Choose how many to add and press Add copies.</Alert>}
        <Field label="Title" htmlFor="b-title"><Input id="b-title" value={existing ? existing.title : f.title} required disabled={!!existing} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Author" htmlFor="b-author"><Input id="b-author" value={f.author} maxLength={120} onChange={(e) => setF({ ...f, author: e.target.value })} /></Field>
        <div className="form-grid">
          <Field label="Shelf" htmlFor="b-shelf"><Input id="b-shelf" value={f.shelf} maxLength={20} onChange={(e) => setF({ ...f, shelf: e.target.value })} /></Field>
          <Field label="Copies" htmlFor="b-copies"><Input id="b-copies" type="number" min={1} max={50} value={f.copies} onChange={(e) => setF({ ...f, copies: e.target.value })} /></Field>
          <Field label="Price ₹ (optional)" htmlFor="b-price"><Input id="b-price" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        </div>
      </form>
    </Modal>
  );
}

interface AuditView { id: string; status: string; startedOn: string; onShelf: number; found: number; issued: number; lost: number; missingCount: number; missing: { accessionNo: string; title: string; shelf: string }[] }

function Audit() {
  const qc = useQueryClient();
  const toast = useToast();
  const [no, setNo] = useState('');
  const [busy, setBusy] = useState('');
  const [last, setLast] = useState<{ missing: number; markedLost: number } | null>(null);
  const q = useApi<{ audit: AuditView | null }>(['library', 'audit'], '/library/audits/current', undefined, { staleTime: 0 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['library'] }); };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  const a = q.data.audit;

  const start = async () => {
    setBusy('start'); setLast(null);
    try { await api('/library/audits', { body: {} }); toast.ok('Audit started'); } catch (e) { toast.error(e); } finally { setBusy(''); refresh(); }
  };
  const scan = async (e: FormEvent) => {
    e.preventDefault();
    if (!a || !no.trim()) return;
    setBusy('scan');
    try {
      const r = await api<{ title: string; warning: string | null }>(`/library/audits/${a.id}/scan`, { body: { accessionNo: no.trim() } });
      if (r.warning) toast.error(new Error(`${r.title}: ${r.warning}`)); else toast.ok(`${r.title} seen`);
      setNo('');
    } catch (e2) { toast.error(e2); } finally { setBusy(''); refresh(); }
  };
  const close = async (markLost: boolean) => {
    if (!a) return;
    setBusy('close');
    try {
      const r = await api<{ missing: number; markedLost: number }>(`/library/audits/${a.id}/close`, { body: { markLost } });
      setLast(r); toast.ok('Audit finished');
    } catch (e) { toast.error(e); } finally { setBusy(''); refresh(); }
  };

  if (!a) {
    return (
      <Card title="Stock audit">
        {last && <Alert tone={last.missing ? 'warn' : 'ok'}>Last audit: {last.missing} missing{last.markedLost ? `, ${last.markedLost} marked lost` : ''}.</Alert>}
        <p className="muted">Scan every book on the shelf. Copies that are not scanned (and not issued to a student) are listed as missing.</p>
        <Button variant="primary" loading={busy === 'start'} onClick={start}>Start audit</Button>
      </Card>
    );
  }
  return (
    <div className="col gap-12">
      <div className="grid-3">
        <Stat label="On shelf (expected)" value={a.onShelf} />
        <Stat label="Scanned" value={a.found} />
        <Stat label="Not found yet" value={a.missingCount} sub={`${a.issued} issued, ${a.lost} lost`} />
      </div>
      <Card title="Scan a copy">
        <form className="row" onSubmit={scan}>
          <Input className="grow" autoFocus placeholder="Copy number, e.g. LIB-00012" value={no} onChange={(e) => setNo(e.target.value)} aria-label="Copy number" />
          <Button variant="primary" type="submit" loading={busy === 'scan'}>Mark seen</Button>
        </form>
      </Card>
      <Card title={`Not found yet (${a.missingCount})`} pad={false}>
        {a.missing.length === 0 ? <Empty icon={<BookOpen />} title="Everything on the shelf has been seen" />
          : a.missing.map((m) => <div key={m.accessionNo} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{m.title}</div><div className="s">{m.accessionNo}{m.shelf ? ` · Shelf ${m.shelf}` : ''}</div></div></div>)}
      </Card>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <Button disabled={!!busy} onClick={() => close(false)}>Finish, keep as is</Button>
        <Button variant="primary" disabled={!!busy || a.missingCount === 0} loading={busy === 'close'} onClick={() => close(true)}>Finish, mark {a.missingCount} lost</Button>
      </div>
    </div>
  );
}

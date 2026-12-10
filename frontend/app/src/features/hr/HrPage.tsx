import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Briefcase, PenSquare, Save } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, STATUS_LABEL, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, SkeletonList, Tabs, Textarea, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import GpsSetup from './GpsSetup';

type Status = 'P' | 'A' | 'L' | 'H';
interface Leave { id: string; userId: string; kind: string; fromDate: string; toDate: string; reason: string; status: string; decisionNote: string | null; name: string; designation: string | null; decidedByName: string | null }
const TONE: Record<string, string> = { pending: 'warn', approved: 'ok', rejected: 'bad' };
const range = (l: Leave) => (l.fromDate === l.toDate ? fmtDate(l.fromDate) : `${fmtDate(l.fromDate, 'short')} – ${fmtDate(l.toDate)}`);

function useHrAction() {
  const qc = useQueryClient();
  const toast = useToast();
  return async (action: () => Promise<unknown>, done: string) => {
    try { await action(); toast.ok(done); } catch (e) { toast.error(e); }
    void qc.invalidateQueries({ queryKey: ['hr'] });
  };
}

function LeaveRow({ leave: l, title, children }: { leave: Leave; title: string; children?: React.ReactNode }) {
  return (
    <div className="m-item" style={{ alignItems: 'flex-start', cursor: 'default', flexWrap: 'wrap' }}>
      <span className="m-icon"><Briefcase /></span>
      <div className="grow" style={{ minWidth: 180 }}>
        <div className="t">{title}</div>
        <div className="s" style={{ overflowWrap: 'anywhere' }}>{l.reason}</div>
        {l.decisionNote && <div className="s">Note: {l.decisionNote}</div>}
        <div className="row-wrap mt-4" style={{ gap: 6 }}>
          <Badge>{l.kind}</Badge>
          <Badge tone={TONE[l.status] ?? ''}>{l.status}</Badge>
          {l.decidedByName && <span className="tiny muted">by {l.decidedByName}</span>}
        </div>
      </div>
      {children}
    </div>
  );
}

export default function HrPage() {
  const { can } = useAuth();
  const manage = can('hr.manage');
  const [tab, setTab] = useState<'mine' | 'requests' | 'attendance' | 'gps'>('mine');
  return (
    <Page title="Staff leave" sub={manage ? 'Leave and staff attendance' : 'My leave and attendance'}>
      <div className="col gap-12">
        {manage && <Tabs value={tab} onChange={setTab} items={[{ value: 'mine', label: 'Mine' }, { value: 'requests', label: 'Requests' }, { value: 'attendance', label: 'Attendance' }, { value: 'gps', label: 'Phone check-in' }]} />}
        {tab === 'mine' ? <Mine /> : tab === 'requests' ? <Requests /> : tab === 'gps' ? <GpsSetup /> : <StaffAttendance />}
      </div>
    </Page>
  );
}

function Mine() {
  const run = useHrAction();
  const [applying, setApplying] = useState(false);
  const q = useApi<{ attendance: { date: string; status: Status }[]; leaves: Leave[] }>(['hr', 'me'], '/hr/me', undefined, { staleTime: 0 });
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  const count = (s: Status) => q.data!.attendance.filter((a) => a.status === s).length;
  return (
    <div className="col gap-12">
      <div className="row-wrap">
        <span className="small muted">This month:</span>
        <Badge tone="ok">{count('P')} present</Badge><Badge tone="bad">{count('A')} absent</Badge><Badge tone="warn">{count('L')} late</Badge><Badge tone="info">{count('H')} half day</Badge>
      </div>
      <div><Button variant="primary" icon={<PenSquare />} onClick={() => setApplying(true)}>Apply for leave</Button></div>
      <Card pad={false}>
        {q.data.leaves.length === 0 ? <Empty icon={<Briefcase />} title="No leave requests" /> : q.data.leaves.map((l) => (
          <LeaveRow key={l.id} leave={l} title={range(l)}>
            {l.status === 'pending' && <Button size="sm" onClick={() => run(() => api(`/hr/leaves/${l.id}/cancel`, { method: 'POST' }), 'Request cancelled')}>Cancel</Button>}
          </LeaveRow>
        ))}
      </Card>
      {applying && <ApplyForm onClose={() => setApplying(false)} />}
    </div>
  );
}

function ApplyForm({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ kind: 'casual', fromDate: todayLocal(), toDate: todayLocal(), reason: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/hr/leaves', { body: f });
      toast.ok('Leave request sent');
      void qc.invalidateQueries({ queryKey: ['hr'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Apply for leave"
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="hr-form" loading={busy}>Send request</Button></>}>
      <form id="hr-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Type" htmlFor="h-kind"><Select id="h-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="casual">Casual</option><option value="sick">Sick</option><option value="other">Other</option></Select></Field>
        <div className="form-grid">
          <Field label="First day" htmlFor="h-from"><Input id="h-from" type="date" value={f.fromDate} required onChange={(e) => setF({ ...f, fromDate: e.target.value, toDate: f.toDate < e.target.value ? e.target.value : f.toDate })} /></Field>
          <Field label="Last day" htmlFor="h-to"><Input id="h-to" type="date" value={f.toDate} min={f.fromDate} required onChange={(e) => setF({ ...f, toDate: e.target.value })} /></Field>
        </div>
        <Field label="Reason" htmlFor="h-why"><Textarea id="h-why" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} required minLength={3} maxLength={500} rows={3} /></Field>
      </form>
    </Modal>
  );
}

function Requests() {
  const { me } = useAuth();
  const run = useHrAction();
  const q = useApi<Leave[]>(['hr', 'requests'], '/hr/leaves', undefined, { staleTime: 0 });
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  const decide = (l: Leave, decision: 'approved' | 'rejected') => run(() => api(`/hr/leaves/${l.id}/decide`, { body: { decision } }), `Leave ${decision}`);
  return (
    <Card pad={false}>
      {q.data.length === 0 ? <Empty icon={<Briefcase />} title="No requests from staff" /> : q.data.map((l) => (
        <LeaveRow key={l.id} leave={l} title={`${l.name} · ${range(l)}`}>
          {l.status === 'pending' && l.userId !== me?.user.id && (
            <div className="row">
              <Button size="sm" onClick={() => decide(l, 'rejected')}>Reject</Button>
              <Button size="sm" variant="primary" onClick={() => decide(l, 'approved')}>Approve</Button>
            </div>
          )}
        </LeaveRow>
      ))}
    </Card>
  );
}

function StaffAttendance() {
  const run = useHrAction();
  const [date, setDate] = useState(todayLocal());
  const [edits, setEdits] = useState<Record<string, Status>>({});
  const [saving, setSaving] = useState(false);
  const q = useApi<{ staff: { id: string; name: string; designation: string | null; status: Status | null; onLeave: boolean }[] }>(['hr', 'attendance', date], '/hr/attendance', { date }, { staleTime: 0 });
  const staff = q.data?.staff ?? [];
  const unmarked = staff.filter((s) => !s.status && !edits[s.id] && !s.onLeave);
  const changed = Object.keys(edits).length;
  const save = async () => {
    setSaving(true);
    await run(async () => {
      await api('/hr/attendance', { method: 'PUT', body: { date, entries: Object.entries(edits).map(([userId, status]) => ({ userId, status })) } });
      await q.refetch();
      setEdits({});
    }, 'Staff attendance saved');
    setSaving(false);
  };
  return (
    <div className="col gap-12">
      <div className="row-wrap">
        <Input type="date" aria-label="Date" value={date} max={todayLocal()} style={{ width: 170 }} onChange={(e) => { setDate(e.target.value || todayLocal()); setEdits({}); }} />
        {unmarked.length > 0 && <Button onClick={() => setEdits((x) => ({ ...x, ...Object.fromEntries(unmarked.map((s) => [s.id, 'P' as Status])) }))}>Mark rest present</Button>}
        <Button variant="primary" icon={<Save />} disabled={!changed} loading={saving} onClick={save}>Save{changed ? ` (${changed})` : ''}</Button>
      </div>
      <Card pad={false}>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : (
          <div className="roster">
            {staff.map((s) => (
              <div key={s.id} className="roster-row" style={{ flexWrap: 'wrap' }}>
                <div className="grow" style={{ minWidth: 150 }}>
                  <div className="bold ellipsis">{s.name}</div>
                  <div className="tiny muted">{s.designation}</div>
                  {s.onLeave && <Badge tone="info">On approved leave</Badge>}
                </div>
                <div className="att-toggle" role="group" aria-label={`Attendance for ${s.name}`}>
                  {(['P', 'A', 'L', 'H'] as const).map((o) => (
                    <button key={o} type="button" data-s={o} aria-pressed={(edits[s.id] ?? s.status) === o} title={STATUS_LABEL[o]} aria-label={STATUS_LABEL[o]} onClick={() => setEdits((x) => ({ ...x, [s.id]: o }))}>{o}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarOff, PenSquare } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useIsMobile } from '@/lib/hooks';
import { fmtDate, fullName, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Pager, Segmented, SkeletonList, Textarea, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { ChildSwitcher, useChild } from '../parent/common';

type Status = 'pending' | 'approved' | 'rejected' | 'cancelled';
interface Leave {
  id: string; fromDate: string; toDate: string; reason: string; status: Status; decisionNote: string | null;
  firstName: string; lastName: string; sectionLabel: string; requestedByName: string | null; decidedByName: string | null;
}
const TONE: Record<Status, string> = { pending: 'warn', approved: 'ok', rejected: 'bad', cancelled: '' };
const range = (l: Leave) => (l.fromDate === l.toDate ? fmtDate(l.fromDate) : `${fmtDate(l.fromDate, 'short')} – ${fmtDate(l.toDate)}`);

function Row({ leave: l, title, children }: { leave: Leave; title: string; children?: React.ReactNode }) {
  return (
    <div className="m-item" style={{ alignItems: 'flex-start', cursor: 'default', flexWrap: 'wrap' }}>
      <span className="m-icon"><CalendarOff /></span>
      <div className="grow" style={{ minWidth: 180 }}>
        <div className="t">{title}</div>
        <div className="s" style={{ overflowWrap: 'anywhere' }}>{l.reason}</div>
        {l.decisionNote && <div className="s">Note: {l.decisionNote}</div>}
        <div className="row-wrap mt-4" style={{ gap: 6 }}>
          <Badge tone={TONE[l.status]}>{l.status}</Badge>
          {l.decidedByName && <span className="tiny muted">by {l.decidedByName}</span>}
        </div>
      </div>
      {children}
    </div>
  );
}

export default function LeavePage() {
  const { isParent } = useAuth();
  return isParent ? <ParentLeave /> : <StaffLeave />;
}

function ParentLeave() {
  const { kids, child, select } = useChild();
  const mobile = useIsMobile();
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const [applying, setApplying] = useState(false);
  const q = useApi<Leave[]>(['leaves', 'child', child?.id], child ? `/parent/children/${child.id}/leaves` : null, undefined, { staleTime: 0 });

  const cancel = async (l: Leave) => {
    if (!(await ask({ title: 'Cancel this request?', body: `Leave for ${range(l)} will not be considered.`, confirm: 'Cancel request', danger: true }))) return;
    try {
      await api(`/parent/leaves/${l.id}/cancel`, { method: 'POST' });
      toast.ok('Leave request cancelled');
      void qc.invalidateQueries({ queryKey: ['leaves'] });
    } catch (e) { toast.error(e); }
  };

  return (
    <Page title="Leave" sub={child ? `${child.firstName} · ${child.className}-${child.sectionName}` : ' '} back
      actions={child && !mobile && <Button variant="primary" icon={<PenSquare />} onClick={() => setApplying(true)}>Apply for leave</Button>}>
      <div className="col gap-12">
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        <Card pad={false}>
          {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
            : !q.data ? <SkeletonList />
            : q.data.length === 0 ? <Empty icon={<CalendarOff />} title="No leave requests">Apply here and the class teacher will be told.</Empty>
            : q.data.map((l) => (
              <Row key={l.id} leave={l} title={range(l)}>
                {l.status === 'pending' && <Button size="sm" onClick={() => cancel(l)}>Cancel</Button>}
              </Row>
            ))}
        </Card>
      </div>
      {child && mobile && <button className="m-fab" aria-label="Apply for leave" onClick={() => setApplying(true)}><PenSquare /></button>}
      {applying && child && <LeaveForm studentId={child.id} name={child.firstName} onClose={() => setApplying(false)} />}
      {dialog}
    </Page>
  );
}

function LeaveForm({ studentId, name, onClose }: { studentId: string; name: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ fromDate: todayLocal(), toDate: todayLocal(), reason: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api(`/parent/children/${studentId}/leaves`, { body: f });
      toast.ok('Leave request sent to the class teacher');
      void qc.invalidateQueries({ queryKey: ['leaves'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`Leave for ${name}`}
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="leave-form" loading={busy}>Send request</Button></>}>
      <form id="leave-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <div className="form-grid">
          <Field label="First day" htmlFor="l-from"><Input id="l-from" type="date" value={f.fromDate} min={todayLocal()} required onChange={(e) => setF({ ...f, fromDate: e.target.value, toDate: f.toDate < e.target.value ? e.target.value : f.toDate })} /></Field>
          <Field label="Last day" htmlFor="l-to"><Input id="l-to" type="date" value={f.toDate} min={f.fromDate} required onChange={(e) => setF({ ...f, toDate: e.target.value })} /></Field>
        </div>
        <Field label="Reason" htmlFor="l-why"><Textarea id="l-why" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} required minLength={3} maxLength={500} rows={3} /></Field>
      </form>
    </Modal>
  );
}

function StaffLeave() {
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<'pending' | ''>('pending');
  const [page, setPage] = useState(1);
  const [rejecting, setRejecting] = useState<Leave | null>(null);
  const [busyId, setBusyId] = useState('');
  const params = { status, page, pageSize: 20 };
  const q = useApi<{ items: Leave[]; total: number }>(['leaves', params], '/leaves', params, { keep: true, staleTime: 0 });

  const decide = async (l: Leave, decision: 'approved' | 'rejected', note = '') => {
    setBusyId(l.id);
    try {
      await api(`/leaves/${l.id}/decide`, { body: { decision, note } });
      toast.ok(`Leave ${decision} — the parent is being notified`);
      setRejecting(null);
    } catch (e) { toast.error(e); } finally {
      setBusyId('');
      void qc.invalidateQueries({ queryKey: ['leaves'] });
    }
  };

  return (
    <Page title="Leave requests" sub={q.data ? `${q.data.total} ${status || 'in total'}` : ' '}>
      <div className="col gap-12">
        <div className="row-wrap"><Segmented value={status} onChange={(v) => { setStatus(v); setPage(1); }} items={[{ value: 'pending', label: 'Pending' }, { value: '', label: 'All' }]} ariaLabel="Filter" /></div>
        <Card pad={false}>
          {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
            : !q.data ? <SkeletonList />
            : q.data.items.length === 0 ? <Empty icon={<CalendarOff />} title={status ? 'Nothing to approve' : 'No leave requests'}>Requests from parents appear here.</Empty>
            : q.data.items.map((l) => (
              <Row key={l.id} leave={l} title={`${fullName(l)} · ${l.sectionLabel} · ${range(l)}`}>
                {l.status === 'pending' && (
                  <div className="row">
                    <Button size="sm" disabled={busyId === l.id} onClick={() => setRejecting(l)}>Reject</Button>
                    <Button size="sm" variant="primary" loading={busyId === l.id} onClick={() => decide(l, 'approved')}>Approve</Button>
                  </div>
                )}
              </Row>
            ))}
          <Pager page={page} pageSize={20} total={q.data?.total ?? 0} onPage={setPage} />
        </Card>
      </div>
      {rejecting && <RejectForm leave={rejecting} busy={busyId === rejecting.id} onClose={() => setRejecting(null)} onReject={(note) => decide(rejecting, 'rejected', note)} />}
    </Page>
  );
}

function RejectForm({ leave, busy, onClose, onReject }: { leave: Leave; busy: boolean; onClose: () => void; onReject: (note: string) => void }) {
  const [note, setNote] = useState('');
  return (
    <Modal open onClose={onClose} title={`Reject leave for ${leave.firstName}?`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} onClick={() => onReject(note)}>Reject</Button></>}>
      <Field label="Note to parent (optional)" htmlFor="l-note"><Textarea id="l-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={3} /></Field>
    </Modal>
  );
}

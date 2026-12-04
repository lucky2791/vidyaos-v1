import { useState } from 'react';
import { EyeOff, Lock } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Segmented, SkeletonList, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, StudentFind, useRefresh, type Kid } from '../kit';

type Tab = 'cases' | 'requests' | 'signals' | 'appointments';

export default function CounsellorPage() {
  const [tab, setTab] = useState<Tab>('cases');
  return (
    <Page title="Counsellor desk">
      <div className="col gap-12">
        <Alert tone="info" title="Private to counsellors."><Lock size={14} /> Notes are stored encrypted, cases show a code until you open one, and every opening is recorded.</Alert>
        <div className="row-wrap"><Segmented value={tab} onChange={setTab} ariaLabel="Section" items={[
          { value: 'cases', label: 'Cases' }, { value: 'requests', label: 'Requests' }, { value: 'signals', label: 'Check-in prompts' }, { value: 'appointments', label: 'Appointments' },
        ]} /></div>
        {tab === 'cases' ? <Cases /> : tab === 'requests' ? <Requests /> : tab === 'signals' ? <Signals /> : <Appointments />}
      </div>
    </Page>
  );
}

function Cases() {
  const toast = useToast();
  const refresh = useRefresh('counsellor');
  const [kid, setKid] = useState<Kid | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const list = useApi<{ id: string; code: string; classLabel: string; followUpOn: string | null; lastSession: string | null }[]>(['counsellor', 'cases'], '/counsellor/cases', undefined, { staleTime: 0 });
  const one = useApi<{ id: string; code: string; status: string; firstName: string; lastName: string; classLabel: string; notes: { id: string; sessionOn: string; body: string }[] }>(
    ['counsellor', 'case', openId], openId ? `/counsellor/cases/${openId}` : null, undefined, { staleTime: 0, gcTime: 0 });
  const start = async () => {
    if (!kid) return;
    try { const r = await api<{ code: string }>('/counsellor/cases', { body: { studentId: kid.id } }); toast.ok(`Case ${r.code} opened`); setKid(null); } catch (e) { toast.error(e); } finally { refresh(); }
  };
  const close = async () => { try { await api(`/counsellor/cases/${openId}/close`, { method: 'POST' }); setOpenId(null); } catch (e) { toast.error(e); } finally { refresh(); } };
  return (
    <>
      <Card title="Open a case">{kid ? <div className="row"><b>{kid.firstName} {kid.lastName}</b><Button size="sm" variant="primary" onClick={start}>Open case</Button><Button size="sm" onClick={() => setKid(null)}>Change</Button></div> : <StudentFind onPick={setKid} />}</Card>
      {list.error && !list.data ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data ? <SkeletonList /> : (
        <Card title="Open cases" pad={false}>
          {list.data.length === 0 ? <Empty icon={<EyeOff />} title="No open cases" /> : list.data.map((c) => (
            <button key={c.id} type="button" className="m-item" onClick={() => setOpenId(c.id)}>
              <span className="grow"><span className="t">{c.code}</span><span className="s"> {c.classLabel}{c.lastSession ? ` · last session ${fmtDate(c.lastSession, 'short')}` : ''}</span></span>
              {c.followUpOn && <Badge tone={c.followUpOn <= todayLocal() ? 'warn' : ''}>Follow up {fmtDate(c.followUpOn, 'short')}</Badge>}
            </button>
          ))}
        </Card>
      )}
      {one.data && (
        <Card title={`${one.data.code} · ${one.data.firstName} ${one.data.lastName} · ${one.data.classLabel}`} actions={<Button size="sm" onClick={() => setOpenId(null)}>Hide</Button>}>
          <div className="row"><Button variant="primary" onClick={() => setWriting(true)}>Add session note</Button><Button onClick={close}>Close case</Button></div>
          {one.data.notes.length === 0 ? <Empty title="No notes yet" /> : one.data.notes.map((n) => <div key={n.id} className="mt-4"><div className="s">{fmtDate(n.sessionOn, 'short')}</div><div>{n.body}</div></div>)}
        </Card>
      )}
      {writing && openId && <FormModal title="Session note" onClose={() => setWriting(false)} initial={{ sessionOn: todayLocal() }}
        fields={[{ key: 'sessionOn', label: 'Session date', type: 'date', required: true }, { key: 'body', label: 'Note (stored encrypted)', type: 'textarea', required: true }, { key: 'followUpOn', label: 'Follow up on', type: 'date' }]}
        onSubmit={async (v) => { await api(`/counsellor/cases/${openId}/notes`, { body: { sessionOn: v.sessionOn, body: v.body, followUpOn: v.followUpOn || undefined } }); refresh(); }} />}
    </>
  );
}

function Requests() {
  const toast = useToast();
  const refresh = useRefresh('counsellor');
  const [booking, setBooking] = useState<string | null>(null);
  const q = useApi<{ id: string; status: string; note: string | null; createdAt: string; firstName: string; lastName: string; className: string; sectionName: string }[]>(['counsellor', 'requests'], '/counsellor/requests', { status: 'all' }, { staleTime: 0 });
  const seen = async (id: string) => { try { await api(`/counsellor/requests/${id}/seen`, { method: 'POST' }); } catch (e) { toast.error(e); } finally { refresh(); } };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      <Card pad={false}>
        {q.data.length === 0 ? <Empty title="No requests" /> : q.data.map((r) => (
          <div key={r.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow"><div className="t">{r.firstName} {r.lastName} · {r.className}-{r.sectionName}</div><div className="s">{r.note ?? 'No note'} · {fmtDate(r.createdAt, 'short')}</div></div>
            {r.status === 'new' && <Button size="sm" onClick={() => seen(r.id)}>Seen</Button>}
            {r.status !== 'scheduled' ? <Button size="sm" variant="primary" onClick={() => setBooking(r.id)}>Book a time</Button> : <Badge tone="ok">Booked</Badge>}
          </div>
        ))}
      </Card>
      {booking && <FormModal title="Book a time" onClose={() => setBooking(null)} submitLabel="Book and tell the parent" initial={{ onDate: todayLocal(), atTime: '11:00' }}
        fields={[{ key: 'onDate', label: 'Date', type: 'date', required: true }, { key: 'atTime', label: 'Time (24 h)', required: true, placeholder: '11:30' }]}
        onSubmit={async (v) => { await api(`/counsellor/requests/${booking}/schedule`, { body: { onDate: v.onDate, atTime: v.atTime } }); refresh(); }} />}
    </>
  );
}

function Signals() {
  const q = useApi<{ rules: Record<string, number>; items: { studentId: string; name: string; classLabel: string; why: string[] }[] }>(['counsellor', 'signals'], '/counsellor/signals', undefined, { staleTime: 0 });
  const toast = useToast();
  const refresh = useRefresh('counsellor');
  const open = async (studentId: string) => { try { const r = await api<{ code: string }>('/counsellor/cases', { body: { studentId } }); toast.ok(`Case ${r.code} opened`); } catch (e) { toast.error(e); } finally { refresh(); } };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      <Alert tone="warn" title="A prompt to look, not a diagnosis.">These come from attendance, marks, leave and exam incidents. Many children on this list are fine.</Alert>
      <Card pad={false}>
        {q.data.items.length === 0 ? <Empty title="Nobody stands out right now" /> : q.data.items.map((s) => (
          <div key={s.studentId} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow"><div className="t">{s.name} · {s.classLabel}</div><div className="s">{s.why.join(' · ')}</div></div>
            <Button size="sm" onClick={() => open(s.studentId)}>Open a case</Button>
          </div>
        ))}
      </Card>
    </>
  );
}

function Appointments() {
  const toast = useToast();
  const refresh = useRefresh('counsellor');
  const q = useApi<{ id: string; onDate: string; atTime: string; firstName: string; lastName: string }[]>(['counsellor', 'appointments'], '/counsellor/appointments', undefined, { staleTime: 0 });
  const set = async (id: string, outcome: 'done' | 'cancelled') => { try { await api(`/counsellor/appointments/${id}/${outcome}`, { method: 'POST' }); } catch (e) { toast.error(e); } finally { refresh(); } };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <Card pad={false}>
      {q.data.length === 0 ? <Empty title="No appointments booked" /> : q.data.map((a) => (
        <div key={a.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
          <div className="grow"><div className="t">{a.firstName} {a.lastName}</div><div className="s">{fmtDate(a.onDate, 'short')} at {a.atTime}</div></div>
          <Button size="sm" onClick={() => set(a.id, 'cancelled')}>Cancel</Button><Button size="sm" variant="primary" onClick={() => set(a.id, 'done')}>Done</Button>
        </div>
      ))}
    </Card>
  );
}

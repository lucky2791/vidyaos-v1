import { useState } from 'react';
import { BadgeCheck, FileWarning, GraduationCap, Plus, Receipt } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, inr, rupeesToPaise } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Meter, Segmented, SkeletonList, Stat, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, useRefresh } from '../kit';

type Tab = 'me' | 'documents' | 'appraisals' | 'claims';

export default function StaffDeskPage() {
  const { can } = useAuth();
  const items: { value: Tab; label: string }[] = [{ value: 'me', label: 'My desk' }, ...(can('hr.manage') ? [{ value: 'documents' as Tab, label: 'Documents' }, { value: 'appraisals' as Tab, label: 'Appraisals' }, { value: 'claims' as Tab, label: 'Claims' }] : [])];
  const [tab, setTab] = useState<Tab>('me');
  return (
    <Page title="Staff desk">
      <div className="col gap-12">
        {items.length > 1 && <div className="row-wrap"><Segmented value={tab} onChange={setTab} ariaLabel="Section" items={items} /></div>}
        {tab === 'me' ? <Mine /> : tab === 'documents' ? <Documents /> : tab === 'appraisals' ? <Appraisals /> : <Claims />}
      </div>
    </Page>
  );
}

const CLAIM_TONE: Record<string, string> = { pending: 'warn', approved: 'ok', rejected: 'bad' };

function Mine() {
  const toast = useToast();
  const refresh = useRefresh('desk');
  const [modal, setModal] = useState<'claim' | 'course' | null>(null);
  const claims = useApi<{ paidPaise: number; pendingPaise: number; travelLimitPaise: number; items: { id: string; kind: string; purpose: string; amountPaise: number; claimDate: string; status: string }[] }>(['desk', 'claims-me'], '/hr/claims/me', undefined, { staleTime: 0 });
  const training = useApi<{ targetHours: number; doneHours: number; leftHours: number; items: { id: string; title: string; hours: number; status: string }[] }>(['desk', 'training'], '/hr/training/me', undefined, { staleTime: 0 });
  const mine = useApi<{ id: string; period: string; status: string; overall: number | null; goals: { title: string; target: string; achieved: string; rating: number }[]; teacherComment: string | null }[]>(['desk', 'appraisal-me'], '/hr/appraisals/me', undefined, { staleTime: 0 });

  const comment = async (id: string) => {
    const text = window.prompt('Your comment');
    if (!text?.trim()) return;
    try { await api(`/hr/appraisals/${id}/comment`, { body: { comment: text.trim() } }); toast.ok('Comment saved'); } catch (e) { toast.error(e); } finally { refresh(); }
  };
  const finish = async (id: string) => { try { await api(`/hr/training/${id}/complete`, { method: 'POST' }); } catch (e) { toast.error(e); } finally { refresh(); } };

  return (
    <>
      {mine.data && mine.data.length > 0 && mine.data.map((a) => (
        <Card key={a.id} title={`Appraisal · ${a.period}`} actions={<Badge tone={a.status === 'signed' ? 'ok' : 'warn'}>{a.status}</Badge>}>
          {a.goals.map((g) => <div key={g.title} className="row" style={{ justifyContent: 'space-between' }}><span>{g.title}{g.achieved ? <span className="muted"> · {g.achieved}</span> : null}</span><b>{g.rating}/5</b></div>)}
          <div className="row mt-4"><b>Overall {a.overall}</b>{a.status === 'shared' && <Button size="sm" onClick={() => comment(a.id)}>{a.teacherComment ? 'Edit comment' : 'Add comment'}</Button>}</div>
          {a.teacherComment && <div className="s mt-4">Your comment: {a.teacherComment}</div>}
        </Card>
      ))}
      <Card title="Training this year" actions={<Button size="sm" icon={<Plus />} onClick={() => setModal('course')}>Add course</Button>}>
        {!training.data ? <SkeletonList rows={2} /> : (
          <div className="col gap-8">
            <div><b>{training.data.doneHours} of {training.data.targetHours} hours</b><span className="muted"> · {training.data.leftHours} left (CBSE)</span></div>
            <Meter value={Math.min(100, (100 * training.data.doneHours) / training.data.targetHours)} />
            {training.data.items.map((t) => (
              <div key={t.id} className="row" style={{ justifyContent: 'space-between' }}><span><GraduationCap size={14} /> {t.title} <span className="muted">· {t.hours} h</span></span>
                {t.status === 'done' ? <Badge tone="ok">Done</Badge> : <Button size="sm" onClick={() => finish(t.id)}>Mark done</Button>}</div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Expense claims" actions={<Button size="sm" icon={<Plus />} onClick={() => setModal('claim')}>New claim</Button>} pad={false}>
        {!claims.data ? <SkeletonList rows={2} /> : (
          <>
            <div className="grid-3" style={{ padding: 12 }}><Stat label="Paid with salary" value={inr(claims.data.paidPaise)} /><Stat label="Pending" value={inr(claims.data.pendingPaise)} /></div>
            {claims.data.items.length === 0 ? <Empty icon={<Receipt />} title="No claims yet" /> : claims.data.items.map((c) => (
              <div key={c.id} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{c.purpose}</div><div className="s">{c.kind} · {fmtDate(c.claimDate, 'short')}</div></div><b>{inr(c.amountPaise)}</b><Badge tone={CLAIM_TONE[c.status]}>{c.status}</Badge></div>
            ))}
          </>
        )}
      </Card>
      {modal === 'claim' && <FormModal title="New expense claim" onClose={() => setModal(null)}
        fields={[{ key: 'kind', label: 'Type', type: 'select', options: ['Local travel', 'Materials', 'Food', 'Other'].map((x) => ({ value: x, label: x })) }, { key: 'purpose', label: 'Purpose', required: true }, { key: 'amount', label: 'Amount ₹', type: 'money', required: true, hint: `Local travel above ${inr(claims.data?.travelLimitPaise ?? 50000)} needs the Principal.` }]}
        onSubmit={async (v) => { const r = await api<{ overLimit: boolean }>('/hr/claims', { body: { kind: v.kind, purpose: v.purpose, amountPaise: rupeesToPaise(v.amount) } }); toast.ok(r.overLimit ? 'Sent. It is above the limit, so the Principal will decide.' : 'Claim sent'); refresh(); }} />}
      {modal === 'course' && <FormModal title="Add a course" onClose={() => setModal(null)}
        fields={[{ key: 'title', label: 'Course', required: true }, { key: 'hours', label: 'Hours', type: 'number', required: true }, { key: 'done', label: 'Status', type: 'select', options: [{ value: 'no', label: 'In progress' }, { value: 'yes', label: 'Already done' }] }]}
        onSubmit={async (v) => { await api('/hr/training', { body: { title: v.title, hours: Number(v.hours), done: v.done === 'yes' } }); refresh(); }} />}
    </>
  );
}

const STATE_TONE: Record<string, string> = { expired: 'bad', soon: 'warn', later: 'info' };

function Documents() {
  const toast = useToast();
  const refresh = useRefresh('desk');
  const [adding, setAdding] = useState(false);
  const q = useApi<{ expired: number; soon: number; later: number; blocked: string[]; items: { id: string; name: string; kind: string; expiresOn: string; state: string; daysLeft: number }[] }>(['desk', 'docs'], '/hr/documents', undefined, { staleTime: 0 });
  const staff = useApi<{ items: { id: string; name: string }[] }>(['desk', 'staff'], '/users', { pageSize: 200 });
  const remind = async () => { try { const r = await api<{ reminded: number }>('/hr/documents/remind', { method: 'POST' }); toast.ok(`${r.reminded} staff reminded`); } catch (e) { toast.error(e); } };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      <div className="grid-3"><Stat label="Expired" value={q.data.expired} /><Stat label="< 30 days" value={q.data.soon} /><Stat label="< 90 days" value={q.data.later} /></div>
      {q.data.blocked.length > 0 && <Alert tone="bad" title="Blocked from duty">{q.data.blocked.join(', ')} — a document has expired. Do not assign duty until it is renewed.</Alert>}
      <div className="row"><Button icon={<Plus />} onClick={() => setAdding(true)}>Add document</Button><Button variant="primary" onClick={remind} disabled={q.data.expired + q.data.soon === 0}>Remind {q.data.expired + q.data.soon}</Button></div>
      <Card pad={false}>
        {q.data.items.length === 0 ? <Empty icon={<FileWarning />} title="Nothing expiring in 90 days" /> : q.data.items.map((d) => (
          <div key={d.id} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{d.kind}</div><div className="s">{d.name} · {fmtDate(d.expiresOn)}</div></div><Badge tone={STATE_TONE[d.state]}>{d.state === 'expired' ? 'Expired' : `${d.daysLeft} d`}</Badge></div>
        ))}
      </Card>
      {adding && <FormModal title="Add document" onClose={() => setAdding(false)}
        fields={[{ key: 'userId', label: 'Staff member', type: 'select', options: (staff.data?.items ?? []).map((u) => ({ value: u.id, label: u.name })) }, { key: 'kind', label: 'Document', required: true, placeholder: 'Police verification' }, { key: 'expiresOn', label: 'Expires on', type: 'date', required: true }]}
        onSubmit={async (v) => { await api('/hr/documents', { body: { userId: v.userId, kind: v.kind, expiresOn: v.expiresOn } }); refresh(); }} />}
    </>
  );
}

function Appraisals() {
  const toast = useToast();
  const refresh = useRefresh('desk');
  const [adding, setAdding] = useState(false);
  const q = useApi<{ id: string; name: string; period: string; status: string; overall: number | null; teacherComment: string | null }[]>(['desk', 'appraisals'], '/hr/appraisals', undefined, { staleTime: 0 });
  const staff = useApi<{ items: { id: string; name: string }[] }>(['desk', 'staff'], '/users', { pageSize: 200 });
  const act = async (id: string, what: 'share' | 'sign') => { try { await api(`/hr/appraisals/${id}/${what}`, { method: 'POST' }); toast.ok(what === 'share' ? 'Shared for comments' : 'Signed off'); } catch (e) { toast.error(e); } finally { refresh(); } };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      <div className="row"><Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>New appraisal</Button></div>
      <Card pad={false}>
        {q.data.length === 0 ? <Empty icon={<BadgeCheck />} title="No appraisals yet" /> : q.data.map((a) => (
          <div key={a.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow"><div className="t">{a.name} · {a.period}</div><div className="s">Overall {a.overall ?? '—'}{a.teacherComment ? ` · “${a.teacherComment}”` : ''}</div></div>
            <Badge tone={a.status === 'signed' ? 'ok' : a.status === 'shared' ? 'info' : ''}>{a.status}</Badge>
            {a.status === 'draft' && <Button size="sm" variant="primary" onClick={() => act(a.id, 'share')}>Share for comments</Button>}
            {a.status === 'shared' && <Button size="sm" variant="primary" onClick={() => act(a.id, 'sign')}>Sign off</Button>}
          </div>
        ))}
      </Card>
      {adding && <FormModal title="New appraisal" onClose={() => setAdding(false)}
        fields={[{ key: 'userId', label: 'Staff member', type: 'select', options: (staff.data?.items ?? []).map((u) => ({ value: u.id, label: u.name })) }, { key: 'period', label: 'Period', required: true, placeholder: 'Mid-year 2026-27' },
          { key: 'g1', label: 'Goal 1', required: true }, { key: 'r1', label: 'Rating 1', type: 'select', options: [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) })) },
          { key: 'g2', label: 'Goal 2' }, { key: 'r2', label: 'Rating 2', type: 'select', options: [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) })) }]}
        onSubmit={async (v) => {
          const goals = [{ title: v.g1, rating: Number(v.r1) }, ...(v.g2.trim() ? [{ title: v.g2, rating: Number(v.r2) }] : [])];
          await api('/hr/appraisals', { method: 'PUT', body: { userId: v.userId, period: v.period, goals } }); refresh();
        }} />}
    </>
  );
}

function Claims() {
  const toast = useToast();
  const refresh = useRefresh('desk');
  const q = useApi<{ id: string; name: string; kind: string; purpose: string; amountPaise: number; claimDate: string }[]>(['desk', 'claims'], '/hr/claims', undefined, { staleTime: 0 });
  const decide = async (id: string, decision: 'approved' | 'rejected') => { try { await api(`/hr/claims/${id}/decide`, { body: { decision } }); toast.ok(decision === 'approved' ? 'Approved. It goes with the next salary.' : 'Rejected'); } catch (e) { toast.error(e); } finally { refresh(); } };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <Card title="Claims to decide" pad={false}>
      {q.data.length === 0 ? <Empty icon={<Receipt />} title="Nothing waiting" /> : q.data.map((c) => (
        <div key={c.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
          <div className="grow"><div className="t">{c.name} · {inr(c.amountPaise)}</div><div className="s">{c.purpose} · {c.kind} · {fmtDate(c.claimDate, 'short')}</div></div>
          <div className="row"><Button size="sm" onClick={() => decide(c.id, 'rejected')}>Reject</Button><Button size="sm" variant="primary" onClick={() => decide(c.id, 'approved')}>Approve</Button></div>
        </div>
      ))}
    </Card>
  );
}

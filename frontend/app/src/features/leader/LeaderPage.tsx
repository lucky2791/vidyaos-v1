import { useState } from 'react';
import { FileText, Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api, openPdf } from '@/lib/api';
import { fmtDate, inr, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Segmented, SkeletonList, Stat, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, useRefresh } from '../kit';

type Tab = 'compliance' | 'sentiment' | 'board';

export default function LeaderPage() {
  const [tab, setTab] = useState<Tab>('compliance');
  return (
    <Page title="Leadership">
      <div className="col gap-12">
        <div className="row-wrap"><Segmented value={tab} onChange={setTab} ariaLabel="Section" items={[{ value: 'compliance', label: 'Compliance' }, { value: 'sentiment', label: 'Parent sentiment' }, { value: 'board', label: 'Board pack' }]} /></div>
        {tab === 'compliance' ? <Compliance /> : tab === 'sentiment' ? <Sentiment /> : <Board />}
      </div>
    </Page>
  );
}

const TONE = { done: 'ok', overdue: 'bad', soon: 'warn', upcoming: '' } as const;
const WORD = { done: 'Done', overdue: 'Overdue', soon: 'Due soon', upcoming: 'Later' } as const;

function Compliance() {
  const { can } = useAuth();
  const toast = useToast();
  const refresh = useRefresh('leader');
  const [adding, setAdding] = useState(false);
  const q = useApi<{
    percentDone: number | null; done: number; overdue: number; soon: number; upcoming: number;
    items: { id: string; title: string; category: string; dueOn: string; doneOn: string | null; owner: string; status: keyof typeof WORD }[];
    signals: { key: string; label: string; count: number; bad: boolean }[];
  }>(['leader', 'compliance'], '/leader/compliance', undefined, { staleTime: 0 });
  const tick = async (id: string) => { try { await api(`/leader/compliance/${id}/done`, { method: 'POST' }); } catch (e) { toast.error(e); } finally { refresh(); } };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  const d = q.data;
  return (
    <>
      <div className="grid-3"><Stat label="Done" value={d.percentDone === null ? '-' : `${d.percentDone}%`} /><Stat label="Overdue" value={d.overdue} /><Stat label="Due in 30 days" value={d.soon} /></div>
      {d.signals.some((s) => s.bad) && <Alert tone="warn" title="From the school's own records">{d.signals.filter((s) => s.bad).map((s) => `${s.label}: ${s.count}`).join(' · ')}</Alert>}
      {can('compliance.manage') && <div className="row"><Button icon={<Plus />} onClick={() => setAdding(true)}>Add item</Button></div>}
      <Card pad={false}>
        {d.items.length === 0 ? <Empty title="No compliance items yet" /> : d.items.map((i) => (
          <div key={i.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow"><div className="t">{i.title}</div><div className="s">{i.category} · due {fmtDate(i.dueOn, 'short')}{i.owner ? ` · ${i.owner}` : ''}</div></div>
            <Badge tone={TONE[i.status]}>{WORD[i.status]}</Badge>
            {!i.doneOn && can('compliance.manage') && <Button size="sm" onClick={() => tick(i.id)}>Mark done</Button>}
          </div>
        ))}
      </Card>
      {adding && <FormModal title="Compliance item" onClose={() => setAdding(false)} initial={{ dueOn: todayLocal() }}
        fields={[
          { key: 'title', label: 'What', required: true }, { key: 'category', label: 'Area', type: 'select', options: ['safety', 'statutory', 'academic', 'hr', 'finance'].map((c) => ({ value: c, label: c })) },
          { key: 'dueOn', label: 'Due on', type: 'date', required: true }, { key: 'owner', label: 'Owner' },
        ]}
        onSubmit={async (v) => { await api('/leader/compliance', { body: { title: v.title, category: v.category, dueOn: v.dueOn, owner: v.owner } }); refresh(); }} />}
    </>
  );
}

function Sentiment() {
  const { can } = useAuth();
  const refresh = useRefresh('leader');
  const [days, setDays] = useState(30);
  const [adding, setAdding] = useState(false);
  const q = useApi<{
    total: number; averageRating: number | null; change: number | null; split: { positive: number; neutral: number; negative: number };
    byCategory: { category: string; count: number; averageRating: number | null; negativePercent: number }[];
    recentNegative: { id: string; category: string; rating: number; body: string; createdAt: string; source: string }[];
  }>(['leader', 'sentiment', days], '/leader/sentiment', { days }, { staleTime: 0 });
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  const d = q.data;
  return (
    <>
      <div className="row-wrap">
        <Segmented value={String(days)} onChange={(v) => setDays(Number(v))} ariaLabel="Period" items={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} />
        {can('compliance.manage') && <Button icon={<Plus />} onClick={() => setAdding(true)}>Log feedback</Button>}
      </div>
      <div className="grid-3">
        <Stat label="Average rating" value={d.averageRating === null ? '-' : `${d.averageRating} / 5`} sub={d.change === null ? undefined : `${d.change >= 0 ? "+" : ""}${d.change} vs before`} />
        <Stat label="Positive" value={`${d.split.positive}%`} /><Stat label="Negative" value={`${d.split.negative}%`} />
      </div>
      <Card title="By area, most concern first" pad={false}>
        {d.byCategory.length === 0 ? <Empty title="No feedback in this period" /> : d.byCategory.map((c) => (
          <div key={c.category} className="m-item" style={{ cursor: 'default' }}>
            <div className="grow"><div className="t" style={{ textTransform: 'capitalize' }}>{c.category}</div><div className="s">{c.count} responses · average {c.averageRating}</div></div>
            <Badge tone={c.negativePercent >= 50 ? 'bad' : c.negativePercent >= 25 ? 'warn' : 'ok'}>{c.negativePercent}% negative</Badge>
          </div>
        ))}
      </Card>
      {d.recentNegative.length > 0 && (
        <Card title="Latest concerns" pad={false}>
          {d.recentNegative.map((r) => <div key={r.id} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{r.body || `Rated ${r.rating} of 5`}</div><div className="s">{r.category} · {r.source} · {fmtDate(r.createdAt, 'short')}</div></div></div>)}
        </Card>
      )}
      {adding && <FormModal title="Log feedback" onClose={() => setAdding(false)}
        fields={[
          { key: 'category', label: 'Area', type: 'select', options: ['teaching', 'communication', 'transport', 'canteen', 'safety', 'fees', 'other'].map((c) => ({ value: c, label: c })) },
          { key: 'rating', label: 'Rating (1 to 5)', type: 'number', required: true }, { key: 'body', label: 'What was said', type: 'textarea' },
        ]}
        onSubmit={async (v) => { await api('/leader/feedback', { body: { category: v.category, rating: Number(v.rating), body: v.body } }); refresh(); }} />}
    </>
  );
}

function Board() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const q = useApi<{
    students: { active: number; attendancePercent: number | null };
    fees: { outstandingPaise: number; collectedThisMonthPaise: number; defaulters: number };
    compliance: { percentDone: number | null; overdue: number; soon: number };
    sentiment: { total: number; averageRating: number | null };
    operations: { openTickets: number; openIncidents: number };
  }>(['leader', 'board'], '/leader/board', undefined, { staleTime: 0 });
  const print = async () => { setBusy(true); try { await openPdf('/leader/board?format=pdf'); } catch (e) { toast.error(e); } finally { setBusy(false); } };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  const d = q.data;
  return (
    <>
      <Alert tone="info" title="Every printed copy carries a watermark with your name and the date.">Printing is recorded in the audit log.</Alert>
      <div className="row"><Button variant="primary" icon={<FileText />} loading={busy} onClick={print}>Open board pack (PDF)</Button></div>
      <div className="grid-3">
        <Stat label="Active students" value={d.students.active} /><Stat label="Attendance, 30 days" value={d.students.attendancePercent === null ? '-' : `${d.students.attendancePercent}%`} /><Stat label="Compliance done" value={d.compliance.percentDone === null ? '-' : `${d.compliance.percentDone}%`} />
        <Stat label="Collected this month" value={inr(d.fees.collectedThisMonthPaise)} /><Stat label="Outstanding" value={inr(d.fees.outstandingPaise)} /><Stat label="Families overdue" value={d.fees.defaulters} />
        <Stat label="Parent rating" value={d.sentiment.averageRating === null ? '-' : `${d.sentiment.averageRating} / 5`} /><Stat label="Open tickets" value={d.operations.openTickets} /><Stat label="Incidents pending" value={d.operations.openIncidents} />
      </div>
    </>
  );
}

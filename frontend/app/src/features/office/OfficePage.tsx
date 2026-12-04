import { useState } from 'react';
import { Phone, Plus, Search, Wallet } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, fmtTime, inr, rupeesToPaise } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Segmented, SkeletonList, Stat, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, opt, useRefresh, type FieldSpec } from '../kit';

type Tab = 'calls' | 'found' | 'cash';

export default function OfficePage() {
  const { can } = useAuth();
  const tabs = [can('office.manage') && { value: 'calls' as Tab, label: 'Calls' }, can('office.manage') && { value: 'found' as Tab, label: 'Lost & found' }, can('pettycash.manage') && { value: 'cash' as Tab, label: 'Petty cash' }].filter(Boolean) as { value: Tab; label: string }[];
  const [tab, setTab] = useState<Tab>(tabs[0]?.value ?? 'calls');
  return (
    <Page title="Front office">
      <div className="col gap-12">
        <div className="row-wrap"><Segmented value={tab} onChange={setTab} ariaLabel="Section" items={tabs} /></div>
        {tab === 'calls' ? <Calls /> : tab === 'found' ? <Found /> : <PettyCash />}
      </div>
    </Page>
  );
}

const PURPOSES = ['admission', 'fees', 'transport', 'complaint', 'other'].map((p) => ({ value: p, label: p[0]!.toUpperCase() + p.slice(1) }));
const STATUS_TONE: Record<string, string> = { done: 'ok', lead: 'info', later: 'warn', missed: 'bad' };

function Calls() {
  const toast = useToast();
  const refresh = useRefresh('office');
  const [adding, setAdding] = useState(false);
  const q = useApi<{ calls: number; missed: number; leads: number; items: { id: string; caller: string; phone: string; purpose: string; status: string; note: string; createdAt: string }[] }>(['office', 'calls'], '/office/calls', undefined, { staleTime: 0 });
  const fields: FieldSpec[] = [
    { key: 'caller', label: 'Caller', required: true }, { key: 'phone', label: 'Phone' },
    { key: 'purpose', label: 'Purpose', type: 'select', options: PURPOSES },
    { key: 'status', label: 'Outcome', type: 'select', options: [{ value: 'done', label: 'Done' }, { value: 'lead', label: 'New lead' }, { value: 'later', label: 'Call back later' }, { value: 'missed', label: 'Missed' }] },
    { key: 'note', label: 'Note', type: 'textarea' },
  ];
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      <div className="grid-3"><Stat label="Calls today" value={q.data.calls} /><Stat label="Missed" value={q.data.missed} /><Stat label="Leads" value={q.data.leads} /></div>
      <Card title="Today's calls" actions={<Button size="sm" icon={<Plus />} onClick={() => setAdding(true)}>Log a call</Button>} pad={false}>
        {q.data.items.length === 0 ? <Empty icon={<Phone />} title="No calls logged today" /> : q.data.items.map((c) => (
          <div key={c.id} className="m-item" style={{ cursor: 'default' }}>
            <span className="muted tiny">{fmtTime(c.createdAt)}</span>
            <div className="grow"><div className="t">{c.caller}</div><div className="s">{c.purpose}{c.note ? ` · ${c.note}` : ''}</div></div>
            <Badge tone={STATUS_TONE[c.status]}>{c.status}</Badge>
          </div>
        ))}
      </Card>
      {adding && <FormModal title="Log a call" fields={fields} onClose={() => setAdding(false)}
        onSubmit={async (v) => { await api('/office/calls', { body: { caller: v.caller, phone: v.phone, purpose: v.purpose, status: v.status, note: v.note } }); toast.ok('Call logged'); refresh(); }} />}
    </>
  );
}

function Found() {
  const toast = useToast();
  const refresh = useRefresh('office');
  const [modal, setModal] = useState<'found' | 'lost' | null>(null);
  const q = useApi<{ items: { id: string; description: string; place: string; foundOn: string; status: string; claimedBy: string | null }[]; matches: { foundId: string; found: string; lostId: string; lost: string; reporter: string; phone: string }[] }>(['office', 'found'], '/office/found', undefined, { staleTime: 0 });
  const mark = async (id: string, status: 'owner_told' | 'claimed') => {
    const claimedBy = status === 'claimed' ? window.prompt('Who collected it?')?.trim() : undefined;
    if (status === 'claimed' && !claimedBy) return;
    try { await api(`/office/found/${id}/status`, { body: { status, claimedBy } }); toast.ok('Updated'); } catch (e) { toast.error(e); } finally { refresh(); }
  };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      <div className="row"><Button icon={<Plus />} onClick={() => setModal('found')}>Found item</Button><Button onClick={() => setModal('lost')}>Parent reported lost</Button></div>
      {q.data.matches.map((m) => <Alert key={m.foundId + m.lostId} tone="warn" title="Possible match">“{m.found}” may be what {m.reporter} lost: “{m.lost}”. Phone {m.phone || '—'}. Check with them before handing over.</Alert>)}
      <Card pad={false}>
        {q.data.items.length === 0 ? <Empty icon={<Search />} title="Nothing recorded" /> : q.data.items.map((i) => (
          <div key={i.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow"><div className="t">{i.description}</div><div className="s">{[i.place, fmtDate(i.foundOn, 'short')].filter(Boolean).join(' · ')}{i.claimedBy ? ` · collected by ${i.claimedBy}` : ''}</div></div>
            <Badge tone={i.status === 'claimed' ? 'ok' : i.status === 'owner_told' ? 'info' : ''}>{i.status.replace('_', ' ')}</Badge>
            {i.status !== 'claimed' && <div className="row">{i.status === 'unclaimed' && <Button size="sm" onClick={() => mark(i.id, 'owner_told')}>Owner told</Button>}<Button size="sm" variant="primary" onClick={() => mark(i.id, 'claimed')}>Collected</Button></div>}
          </div>
        ))}
      </Card>
      {modal === 'found' && <FormModal title="Found item" onClose={() => setModal(null)} fields={[{ key: 'description', label: 'What is it?', required: true }, { key: 'place', label: 'Where was it found?' }]}
        onSubmit={async (v) => { await api('/office/found', { body: { description: v.description, place: v.place } }); refresh(); }} />}
      {modal === 'lost' && <FormModal title="Reported lost" onClose={() => setModal(null)} fields={[{ key: 'description', label: 'What was lost?', required: true }, { key: 'reporter', label: 'Parent or student name', required: true }, { key: 'phone', label: 'Phone' }]}
        onSubmit={async (v) => { await api('/office/lost', { body: { description: v.description, reporter: v.reporter, phone: v.phone } }); refresh(); }} />}
    </>
  );
}

function PettyCash() {
  const toast = useToast();
  const refresh = useRefresh('office');
  const [kind, setKind] = useState<'spend' | 'topup' | null>(null);
  const q = useApi<{ limitPaise: number; balancePaise: number; spentThisMonthPaise: number; entriesThisMonth: number; low: boolean; items: { id: string; kind: string; head: string; amountPaise: number; billRef: string | null; note: string; entryDate: string }[] }>(['office', 'cash'], '/office/petty-cash', undefined, { staleTime: 0 });
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      <div className="grid-3"><Stat label="Balance" value={inr(q.data.balancePaise)} sub={`Limit ${inr(q.data.limitPaise)}`} /><Stat label="Spent this month" value={inr(q.data.spentThisMonthPaise)} /><Stat label="Entries" value={q.data.entriesThisMonth} /></div>
      {q.data.low && <Alert tone="warn">Cash is low. Ask for a top-up.</Alert>}
      <div className="row"><Button variant="primary" icon={<Plus />} onClick={() => setKind('spend')}>Add spend</Button><Button onClick={() => setKind('topup')}>Top-up</Button></div>
      <Card pad={false}>
        {q.data.items.length === 0 ? <Empty icon={<Wallet />} title="No entries yet" /> : q.data.items.map((e) => (
          <div key={e.id} className="m-item" style={{ cursor: 'default' }}>
            <div className="grow"><div className="t">{e.head}</div><div className="s">{fmtDate(e.entryDate, 'short')}{e.billRef ? ` · bill ${e.billRef}` : ''}{e.note ? ` · ${e.note}` : ''}</div></div>
            <b style={{ color: e.kind === 'topup' ? 'var(--ok)' : undefined }}>{e.kind === 'topup' ? '+' : '−'}{inr(e.amountPaise)}</b>
          </div>
        ))}
      </Card>
      {kind && <FormModal title={kind === 'spend' ? 'Add spend' : 'Top-up'} onClose={() => setKind(null)}
        fields={[{ key: 'head', label: 'Head', required: true, placeholder: kind === 'spend' ? 'Courier, tea, photocopy…' : 'Bank' }, { key: 'amount', label: 'Amount ₹', type: 'money', required: true },
          ...(kind === 'spend' ? [{ key: 'billRef', label: 'Bill number', required: true } as FieldSpec] : []), { key: 'note', label: 'Note' }]}
        onSubmit={async (v) => { await api('/office/petty-cash', { body: { kind, head: v.head, amountPaise: rupeesToPaise(v.amount), billRef: opt(v.billRef), note: v.note } }); toast.ok('Saved'); refresh(); }} />}
    </>
  );
}

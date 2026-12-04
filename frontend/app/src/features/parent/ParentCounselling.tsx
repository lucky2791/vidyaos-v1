import { useState } from 'react';
import { HeartHandshake } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, SkeletonList } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, useRefresh } from '../kit';
import { ChildSwitcher, useChild } from './common';

/** Ask the school counsellor for a private talk. The note is readable only by counsellors. */
export default function ParentCounselling() {
  const { kids, child, select } = useChild();
  const refresh = useRefresh('counselling');
  const [asking, setAsking] = useState(false);
  const q = useApi<{ requests: { id: string; status: string; createdAt: string }[]; appointments: { id: string; onDate: string; atTime: string }[] }>(
    ['counselling', child?.id], child ? `/parent/children/${child.id}/counsellor` : null, undefined, { staleTime: 0 });
  return (
    <Page title="Counsellor">
      <div className="col gap-12">
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        <Alert tone="info" title="Private.">What you write here is read only by the school counsellor, not by teachers or the office. Counsellor notes are never shown in this app.</Alert>
        <div className="row"><Button variant="primary" icon={<HeartHandshake />} disabled={!child} onClick={() => setAsking(true)}>Ask for a private talk</Button></div>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : (
          <>
            <Card title="Booked" pad={false}>
              {q.data.appointments.length === 0 ? <Empty title="No appointment booked" /> : q.data.appointments.map((a) => <div key={a.id} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{fmtDate(a.onDate, 'short')} at {a.atTime}</div></div></div>)}
            </Card>
            <Card title="My requests" pad={false}>
              {q.data.requests.length === 0 ? <Empty title="No requests yet" /> : q.data.requests.map((r) => (
                <div key={r.id} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{fmtDate(r.createdAt, 'short')}</div></div><Badge tone={r.status === 'scheduled' ? 'ok' : 'warn'}>{r.status === 'new' ? 'Waiting' : r.status === 'seen' ? 'Seen' : 'Booked'}</Badge></div>
              ))}
            </Card>
          </>
        )}
        {asking && child && <FormModal title="Ask for a private talk" onClose={() => setAsking(false)} submitLabel="Send to the counsellor"
          fields={[{ key: 'note', label: 'Anything you want the counsellor to know (optional)', type: 'textarea' }]}
          onSubmit={async (v) => { await api(`/parent/children/${child.id}/counsellor`, { body: { note: v.note } }); refresh(); }} />}
      </div>
    </Page>
  );
}

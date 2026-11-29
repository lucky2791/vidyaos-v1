import { ShieldCheck } from 'lucide-react';
import { useApi } from '@/lib/query';
import { useIsMobile, useSearchState } from '@/lib/hooks';
import { fmtDateTime } from '@/lib/format';
import { Badge, Card, Empty, ErrorState, Input, Pager, Select, SkeletonList } from '@/ui';
import { Page } from '@/layout/Shell';

const describe = (meta: Record<string, unknown>) =>
  Object.entries(meta ?? {}).filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(' · ');

export default function AuditPage() {
  const mobile = useIsMobile();
  const [f, setF] = useSearchState({ action: '', from: '', to: '', page: '1' });
  const page = Number(f.page) || 1;
  const params = { ...f, page, pageSize: 40 };
  const q = useApi<any>(['audit', params], '/audit', params, { keep: true });
  const items: any[] = q.data?.items ?? [];
  return (
    <Page title="Audit log" sub="Every change in this school — who, what and when. Entries cannot be edited or deleted.">
      <Card pad={false}>
        <div className="toolbar">
          <Select value={f.action} onChange={(e) => setF({ action: e.target.value, page: '1' })} aria-label="Area"><option value="">All areas</option>{q.data?.actions.map((a: string) => <option key={a} value={a}>{a}</option>)}</Select>
          <Input type="date" value={f.from} onChange={(e) => setF({ from: e.target.value, page: '1' })} aria-label="From" style={{ width: 160 }} />
          <Input type="date" value={f.to} onChange={(e) => setF({ to: e.target.value, page: '1' })} aria-label="To" style={{ width: 160 }} />
        </div>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : items.length === 0 ? <Empty icon={<ShieldCheck />} title="No entries" /> : mobile ? (
          <div>{items.map((a) => (
            <div key={a.id} className="m-item" style={{ cursor: 'default' }}>
              <div className="grow"><div className="t mono small">{a.action}</div><div className="s">{a.userName ?? 'System'} · {fmtDateTime(a.createdAt)}</div><div className="tiny muted">{describe(a.meta)}</div></div>
            </div>
          ))}</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th><th>IP</th></tr></thead>
              <tbody>{items.map((a) => (
                <tr key={a.id}>
                  <td className="nowrap small">{fmtDateTime(a.createdAt)}</td><td>{a.userName ?? <span className="muted">System</span>}</td>
                  <td><Badge tone="brand">{a.action}</Badge></td><td className="small muted">{describe(a.meta) || '—'}</td><td className="mono tiny">{a.ip ?? '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <Pager page={page} pageSize={40} total={q.data?.total ?? 0} onPage={(p) => setF({ page: String(p) })} />
      </Card>
    </Page>
  );
}

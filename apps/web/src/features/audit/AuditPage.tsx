import { ShieldCheck } from 'lucide-react';
import { useApi } from '@/lib/query';
import { useIsMobile, useSearchState } from '@/lib/hooks';
import { fmtDateTime } from '@/lib/format';
import { Badge, Card, Empty, ErrorState, Input, Pager, Select, SkeletonList } from '@/ui';
import { Page } from '@/layout/Shell';
import { DataTable, allPages } from '@/ui/DataTable';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const describe = (meta: Record<string, unknown>) =>
  Object.entries(meta ?? {}).filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(' · ');

export default function AuditPage() {
  const { can } = useAuth();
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
          <DataTable
            id="audit" title="Audit log" rows={items} rowKey={(a) => String(a.id)}
            exportable={can('reports.read') ? { fileName: 'audit-log', all: () => allPages((n, size) => api('/audit', { query: { ...params, page: n, pageSize: size } })) } : undefined}
            columns={[
              { key: 'when', header: 'When', required: true, value: (a) => fmtDateTime(a.createdAt), cell: (a) => <span className="nowrap small">{fmtDateTime(a.createdAt)}</span> },
              { key: 'who', header: 'Who', value: (a) => a.userName ?? 'System', cell: (a) => a.userName ?? <span className="muted">System</span> },
              { key: 'action', header: 'Action', value: (a) => a.action, cell: (a) => <Badge tone="brand">{a.action}</Badge> },
              { key: 'details', header: 'Details', value: (a) => describe(a.meta), cell: (a) => <span className="small muted">{describe(a.meta) || '—'}</span> },
              { key: 'ip', header: 'IP', value: (a) => a.ip, cell: (a) => <span className="mono tiny">{a.ip ?? '—'}</span> },
            ]}
          />
        )}
        <Pager page={page} pageSize={40} total={q.data?.total ?? 0} onPage={(p) => setF({ page: String(p) })} />
      </Card>
    </Page>
  );
}

import { ShieldCheck } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useIsMobile, useSearchState } from '@/lib/hooks';
import { fmtDateTime } from '@/lib/format';
import { Badge, Card, Empty, ErrorState, Pager, Select, SkeletonList } from '@/ui';
import { DataTable, allPages } from '@/ui/DataTable';
import { Page } from '@/layout/Shell';

interface Entry { id: string; action: string; createdAt: string; ip: string | null; userName: string | null; schoolName: string | null; meta: Record<string, unknown> }

const details = (meta: Record<string, unknown>) => Object.entries(meta ?? {}).filter(([, v]) => v !== null && typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(' · ');

export default function PlatformAudit() {
  const mobile = useIsMobile();
  const [f, setF] = useSearchState({ schoolId: '', action: '', page: '1' });
  const page = Number(f.page) || 1;
  const params = { ...f, page, pageSize: 40 };
  const q = useApi<{ items: Entry[]; total: number; actions: string[] }>(['platform-audit', params], '/platform/audit', params, { keep: true, staleTime: 0 });
  const schools = useApi<{ id: string; name: string }[]>(['platform-schools', ''], '/platform/schools');
  const items = q.data?.items ?? [];
  return (
    <Page title="Platform audit log" sub="Who did what, across all schools. Details are shown only for platform actions.">
      <Card pad={false}>
        <div className="toolbar">
          <Select aria-label="School" value={f.schoolId} onChange={(e) => setF({ schoolId: e.target.value, page: '1' })}><option value="">All schools and platform</option>{schools.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
          <Select aria-label="Action" value={f.action} onChange={(e) => setF({ action: e.target.value, page: '1' })}><option value="">All actions</option>{q.data?.actions.map((a) => <option key={a}>{a}</option>)}</Select>
        </div>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : items.length === 0 ? <Empty icon={<ShieldCheck />} title="No entries" /> : mobile ? (
          <div>{items.map((a) => (
            <div key={a.id} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t mono small">{a.action}</div><div className="s">{a.userName ?? 'System'} · {a.schoolName ?? 'Platform'} · {fmtDateTime(a.createdAt)}</div></div></div>
          ))}</div>
        ) : (
          <DataTable
            id="platform-audit" title="Platform audit log" rows={items} rowKey={(a) => String(a.id)}
            exportable={{ fileName: 'platform-audit', all: () => allPages<Entry>((n, size) => api('/platform/audit', { query: { ...params, page: n, pageSize: size } })) }}
            columns={[
              { key: 'when', header: 'When', required: true, value: (a) => fmtDateTime(a.createdAt), cell: (a) => <span className="nowrap small">{fmtDateTime(a.createdAt)}</span> },
              { key: 'school', header: 'School', value: (a) => a.schoolName ?? 'Platform', cell: (a) => a.schoolName ?? <span className="muted">Platform</span> },
              { key: 'who', header: 'Who', value: (a) => a.userName ?? 'System', cell: (a) => a.userName ?? <span className="muted">System</span> },
              { key: 'action', header: 'Action', value: (a) => a.action, cell: (a) => <Badge tone="brand">{a.action}</Badge> },
              { key: 'details', header: 'Details', value: (a) => details(a.meta), cell: (a) => <span className="small muted">{details(a.meta) || '—'}</span> },
              { key: 'ip', header: 'IP', value: (a) => a.ip, cell: (a) => <span className="mono tiny">{a.ip ?? '—'}</span> },
            ]}
          />
        )}
        <Pager page={page} pageSize={40} total={q.data?.total ?? 0} onPage={(p) => setF({ page: String(p) })} />
      </Card>
    </Page>
  );
}

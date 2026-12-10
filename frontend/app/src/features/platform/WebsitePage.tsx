import { useAuth } from '@/lib/auth';
import { useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useApi } from '@/lib/query';
import { fmtDateTime } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, SkeletonList, Stat, useConfirm, useToast } from '@/ui';
import { DataTable } from '@/ui/DataTable';
import { Page } from '@/layout/Shell';

interface Overview {
  totals: { leads30d: number; waiting: number; qualified: number; won: number };
  sources: { source: string; leads: number; signups: number }[];
  audit: { summary: { checkedAt: string; pages: number; indexable: number; errors: number; warnings: number }; issues: { severity: string; rule: string; pages: number; example: string }[] } | null;
  performance: { checkedAt: string; results: { page: string; lcpMs: number; cls: number; totalKb: number; verdict: string }[] } | null;
}
interface Lead {
  id: string; name: string; role: string; school: string; city: string; students: string; phone: string; email: string; callTime: string; message: string;
  utmSource: string; referrer: string; landingPage: string; status: string; createdAt: string;
}
const STATUSES = ['new', 'contacted', 'qualified', 'won', 'lost'];
const cameFrom = (l: Lead) => l.utmSource || l.referrer || 'direct';

/** Platform admin only: enquiries from the website, and whether the site is healthy. */
export default function WebsitePage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const { can } = useAuth();
  const edit = can('platform.website.manage');
  const q = useApi<Overview>(['website'], '/platform/website', undefined, { staleTime: 0 });
  const leads = useApi<Lead[]>(['website-leads'], '/platform/leads', undefined, { staleTime: 0 });
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['website'] }), qc.invalidateQueries({ queryKey: ['website-leads'] })]);

  const change = async (fn: () => Promise<unknown>, done: string) => {
    try { await fn(); toast.ok(done); await refresh(); } catch (e) { toast.error(e); }
  };
  const remove = async (l: Lead) => {
    if (await ask({ title: 'Delete this enquiry?', body: `${l.name}, ${l.school}. This cannot be undone.`, confirm: 'Delete', danger: true })) {
      await change(() => api(`/platform/leads/${l.id}`, { method: 'DELETE' }), 'Enquiry deleted');
    }
  };

  const d = q.data;
  return (
    <Page title="Website" sub="Enquiries, where they came from, and website health">
      {dialog}
      {q.error && !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d ? <SkeletonList /> : (
        <div className="col gap-12">
          <div className="grid grid-4">
            <Stat label="Enquiries, 30 days" value={d.totals.leads30d} />
            <Stat label="Waiting for a call" value={d.totals.waiting} />
            <Stat label="Qualified" value={d.totals.qualified} />
            <Stat label="Became customers" value={d.totals.won} />
          </div>

          <Card title="Demo requests" pad={false}>
            {!leads.data ? <SkeletonList /> : leads.data.length === 0 ? <Empty title="No demo requests yet">Requests from the website’s demo form appear here.</Empty> : (
              <DataTable
                id="leads" title="Demo requests" rows={leads.data} rowKey={(l) => l.id} exportable={{ fileName: 'demo-requests' }}
                columns={[
                  { key: 'when', header: 'When', required: true, sortBy: (l) => l.createdAt, value: (l) => fmtDateTime(l.createdAt), cell: (l) => <span className="nowrap small">{fmtDateTime(l.createdAt)}</span> },
                  { key: 'school', header: 'School', sortBy: (l) => l.school, value: (l) => `${l.school}, ${l.city}`, cell: (l) => <><div className="bold">{l.school}</div><div className="tiny muted">{l.city}{l.students ? ` · ${l.students} students` : ''}</div></> },
                  { key: 'contact', header: 'Contact', value: (l) => `${l.name} (${l.role}) ${l.phone} ${l.email}`, cell: (l) => <><div className="small">{l.name} · {l.role}</div><div className="tiny muted"><a href={`tel:${l.phone}`}>{l.phone}</a>{l.email ? ` · ${l.email}` : ''}{l.callTime ? ` · ${l.callTime}` : ''}</div>{l.message && <div className="tiny" style={{ overflowWrap: 'anywhere' }}>{l.message}</div>}</> },
                  { key: 'source', header: 'Came from', sortBy: cameFrom, value: cameFrom, cell: (l) => <><div className="small">{cameFrom(l)}</div><div className="tiny muted">{l.landingPage}</div></> },
                  { key: 'status', header: 'Status', sortBy: (l) => l.status, value: (l) => l.status, cell: (l) => (
                    <select className="select" disabled={!edit} aria-label={`Status of ${l.school}`} value={l.status} onChange={(e) => change(() => api(`/platform/leads/${l.id}`, { method: 'PATCH', body: { status: e.target.value } }), 'Saved')}>
                      {STATUSES.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  ) },
                  { key: 'remove', header: '', cell: (l) => edit && <Button size="sm" variant="ghost" iconOnly aria-label={`Delete ${l.school}`} icon={<Trash2 />} onClick={() => remove(l)} /> },
                ]}
              />
            )}
          </Card>

          <div className="grid grid-2">
            <Card title="Where they came from (30 days)" pad={false}>
              {d.sources.length === 0 ? <Empty title="Nothing yet" /> : d.sources.map((s) => (
                <div key={s.source} className="m-item" style={{ cursor: 'default' }}>
                  <div className="grow"><div className="t">{s.source}</div></div>
                  <div className="s">{s.leads} enquiries · {s.signups} registrations</div>
                </div>
              ))}
            </Card>
            <Card title="Search traffic">
              <div className="small muted">Not connected. Visits, search queries and indexed pages come from Google Search Console, Bing Webmaster Tools and Google Analytics once the site is live on its own domain. VidyaOS shows no estimated or sample figures here.</div>
            </Card>
          </div>

          <Card title="SEO health" actions={d.audit ? <Badge tone={d.audit.summary.errors ? 'bad' : 'ok'}>{d.audit.summary.errors} errors · {d.audit.summary.warnings} warnings</Badge> : undefined}>
            {!d.audit ? <Alert tone="info">No report found. Run “npm run seo:audit” for the website and set SEO_REPORT_DIR to the report folder.</Alert> : (
              <div className="col gap-4">
                <div className="small muted">{d.audit.summary.pages} pages checked, {d.audit.summary.indexable} offered to search engines · {fmtDateTime(d.audit.summary.checkedAt)}</div>
                {d.audit.issues.map((i) => <div key={i.rule} className="row gap-12 small"><Badge tone={i.severity === 'error' ? 'bad' : 'warn'}>{i.pages}</Badge><span className="grow">{i.rule}</span><span className="tiny muted">{i.example}</span></div>)}
              </div>
            )}
          </Card>

          {d.performance && (
            <Card title="Speed (test bench, slowed phone)">
              <div className="col gap-4">
                {d.performance.results.map((r) => <div key={r.page} className="row gap-12 small"><span className="grow">{r.page}</span><span className="num muted">{(r.lcpMs / 1000).toFixed(1)} s · shift {r.cls} · {r.totalKb} KB</span><Badge tone={r.verdict === 'good' ? 'ok' : r.verdict === 'poor' ? 'bad' : 'warn'}>{r.verdict}</Badge></div>)}
                <div className="tiny muted">Checked {fmtDateTime(d.performance.checkedAt)}. Real visitors’ figures come from Search Console.</div>
              </div>
            </Card>
          )}
        </div>
      )}
    </Page>
  );
}

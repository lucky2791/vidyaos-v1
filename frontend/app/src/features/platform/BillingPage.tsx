import { Link } from 'react-router-dom';
import { useApi } from '@/lib/query';
import { useIsMobile } from '@/lib/hooks';
import { fmtDate, inr, todayLocal } from '@/lib/format';
import { Alert, Badge, Card, ErrorState, SkeletonList, Stat } from '@/ui';
import { DataTable } from '@/ui/DataTable';
import { Page } from '@/layout/Shell';

interface Row { id: string; name: string; code: string; plan: string; status: string; paidUntil: string | null; students: number; aiRequests: number; smsSent: number; yearlyPaise: number }
interface Billing { schools: Row[]; totalPaise: number }

export default function BillingPage() {
  const mobile = useIsMobile();
  const q = useApi<Billing>(['platform-billing'], '/platform/billing', undefined, { staleTime: 0 });
  const d = q.data;
  const today = todayLocal();
  const paid = (r: Row) => (r.paidUntil ? `${r.paidUntil < today ? 'Expired' : 'Until'} ${fmtDate(r.paidUntil)}` : '—');

  return (
    <Page title="Usage & billing" sub="What each school would pay for a year at today's student count"
      actions={<Link to="/plans" className="btn">Edit plan prices</Link>}>
      {q.error && !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d ? <SkeletonList /> : (
        <div className="stack">
          <Alert tone="info">Estimates from active students and plan prices, before GST. Money actually received and the tax invoices are under <Link to="/revenue">Revenue &amp; GST</Link>. A school becomes read-only some days after its paid period ends.</Alert>
          <div className="grid grid-2">
            <Stat label="Estimated per year, all active schools" value={inr(d.totalPaise)} sub={`${d.schools.reduce((s, r) => s + r.students, 0).toLocaleString('en-IN')} students`} />
            <Stat label="Paid period over" value={d.schools.filter((r) => r.paidUntil && r.paidUntil < today).length} sub="Follow up with these schools" />
          </div>
          <Card pad={false}>
            {mobile ? d.schools.map((r) => (
              <Link key={r.id} to={`/schools/${r.id}`} className="m-item"><span className="grow"><span className="t" style={{ display: 'block' }}>{r.name}</span><span className="s">{r.plan} · {r.students} students · {paid(r)}</span></span><span className="bold num">{inr(r.yearlyPaise)}</span></Link>
            )) : (
              <DataTable
                id="billing" title="Billing" rows={d.schools} rowKey={(r) => r.id} exportable={{ fileName: 'billing-estimate' }}
                columns={[
                  { key: 'school', header: 'School', required: true, sortBy: (r) => r.name, value: (r) => r.name, cell: (r) => <Link to={`/schools/${r.id}`} className="bold">{r.name}</Link> },
                  { key: 'plan', header: 'Plan', sortBy: (r) => r.plan, value: (r) => r.plan, cell: (r) => <Badge tone="brand">{r.plan}</Badge> },
                  { key: 'status', header: 'Status', sortBy: (r) => r.status, value: (r) => r.status, cell: (r) => <Badge tone={r.status === 'active' ? 'ok' : 'bad'}>{r.status}</Badge> },
                  { key: 'paid', header: 'Paid period', sortBy: (r) => r.paidUntil ?? '', value: paid, cell: (r) => <span style={{ color: r.paidUntil && r.paidUntil < today ? 'var(--bad)' : undefined }}>{paid(r)}</span> },
                  { key: 'students', header: 'Students', align: 'right', sortBy: (r) => r.students, value: (r) => r.students, cell: (r) => r.students },
                  { key: 'ai', header: 'AI requests (month)', align: 'right', sortBy: (r) => r.aiRequests, value: (r) => r.aiRequests, cell: (r) => r.aiRequests },
                  { key: 'sms', header: 'SMS to parents (month)', align: 'right', sortBy: (r) => r.smsSent, value: (r) => r.smsSent, cell: (r) => r.smsSent },
                  { key: 'amount', header: 'Estimate per year', align: 'right', sortBy: (r) => r.yearlyPaise, value: (r) => r.yearlyPaise / 100, cell: (r) => <span className="bold">{inr(r.yearlyPaise)}</span> },
                ]}
              />
            )}
          </Card>
        </div>
      )}
    </Page>
  );
}

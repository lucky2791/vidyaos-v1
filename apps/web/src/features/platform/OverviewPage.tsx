import { Link } from 'react-router-dom';
import { Activity, Building2, GraduationCap, Sparkles, Users, Wallet } from 'lucide-react';
import { useApi } from '@/lib/query';
import { fmtDate, inr, inrShort } from '@/lib/format';
import { Card, Empty, ErrorState, SkeletonList, Stat } from '@/ui';
import { BarChart, Donut } from '@/ui/charts';
import { Page } from '@/layout/Shell';

interface Overview {
  totals: { schools: number; activeSchools: number; students: number; staff: number; parents: number; signedIn7d: number; aiRequests: number; failedJobs: number };
  byPlan: { plan: string; schools: number }[];
  collections: { label: string; amountPaise: number }[];
  top: { id: string; name: string; city: string | null; students: number }[];
  quiet: { id: string; name: string; lastLoginAt: string | null }[];
}

const n = (v: number) => v.toLocaleString('en-IN');

export default function OverviewPage() {
  const q = useApi<Overview>(['platform-overview'], '/platform/overview', undefined, { staleTime: 0 });
  const d = q.data;
  return (
    <Page title="Platform overview" sub="All schools on VidyaOS">
      {q.error && !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d ? <SkeletonList /> : (
        <div className="stack">
          <div className="grid grid-4">
            <Stat icon={<Building2 />} label="Schools" value={d.totals.schools} sub={`${d.totals.activeSchools} active`} />
            <Stat icon={<GraduationCap />} label="Students" value={n(d.totals.students)} />
            <Stat icon={<Users />} label="Staff and parents" value={n(d.totals.staff + d.totals.parents)} sub={`${n(d.totals.staff)} staff · ${n(d.totals.parents)} parents`} />
            <Stat icon={<Activity />} label="Signed in (7 days)" value={n(d.totals.signedIn7d)} sub={d.totals.failedJobs ? <Link to="/health">{d.totals.failedJobs} failed background jobs</Link> : 'No failed jobs'} />
            <Stat icon={<Sparkles />} label="AI requests this month" value={n(d.totals.aiRequests)} />
            <Stat icon={<Wallet />} label="Fees through the platform (6 months)" value={inrShort(d.collections.reduce((s, c) => s + Number(c.amountPaise), 0))} />
          </div>
          <div className="grid grid-3">
            <Card className="span-2" title="School fees collected per month">
              <BarChart ariaLabel="Fees collected per month across schools" data={d.collections.map((c) => ({ label: c.label, value: Number(c.amountPaise) / 100, hint: inr(c.amountPaise) }))} format={(v) => inrShort(v * 100)} />
            </Card>
            <Card title="Schools by plan">
              {d.byPlan.length ? <Donut data={d.byPlan.map((p) => ({ label: p.plan, value: p.schools }))} /> : <Empty title="No schools yet" />}
            </Card>
            <Card className="span-2" title="Largest schools" pad={false}>
              {d.top.map((s) => (
                <Link key={s.id} to={`/schools/${s.id}`} className="m-item"><span className="grow t">{s.name}<span className="s" style={{ display: 'block', fontWeight: 400 }}>{s.city}</span></span><span className="num bold">{n(s.students)}</span></Link>
              ))}
            </Card>
            <Card title="No sign-in for 14 days" pad={false}>
              {d.quiet.length === 0 ? <Empty title="Every school is active" /> : d.quiet.map((s) => (
                <Link key={s.id} to={`/schools/${s.id}`} className="m-item"><span className="grow t">{s.name}</span><span className="tiny muted">{s.lastLoginAt ? fmtDate(s.lastLoginAt, 'short') : 'Never'}</span></Link>
              ))}
            </Card>
          </div>
        </div>
      )}
    </Page>
  );
}

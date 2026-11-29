import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useIsMobile } from '@/lib/hooks';
import { inr, rupeesToPaise } from '@/lib/format';
import { Alert, Badge, Button, Card, ErrorState, Field, Input, SkeletonList, Stat, useToast } from '@/ui';
import { DataTable } from '@/ui/DataTable';
import { Page } from '@/layout/Shell';

type Plan = 'trial' | 'standard' | 'premium';
interface Row { id: string; name: string; code: string; plan: Plan; status: string; students: number; aiRequests: number; yearlyPaise: number }
interface Billing { prices: Record<Plan, number>; schools: Row[]; totalPaise: number }

export default function BillingPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const mobile = useIsMobile();
  const q = useApi<Billing>(['platform-billing'], '/platform/billing', undefined, { staleTime: 0 });
  const [form, setForm] = useState<Record<Plan, string>>({ trial: '', standard: '', premium: '' });
  const [busy, setBusy] = useState(false);
  const d = q.data;
  useEffect(() => { if (d) setForm({ trial: String(d.prices.trial / 100), standard: String(d.prices.standard / 100), premium: String(d.prices.premium / 100) }); }, [d?.prices.trial, d?.prices.standard, d?.prices.premium]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await api('/platform/billing/prices', { method: 'PUT', body: { trial: rupeesToPaise(form.trial || '0'), standard: rupeesToPaise(form.standard || '0'), premium: rupeesToPaise(form.premium || '0') } });
      toast.ok('Prices saved');
      await qc.invalidateQueries({ queryKey: ['platform-billing'] });
    } catch (e2) { toast.error(e2); }
    setBusy(false);
  };

  return (
    <Page title="Usage & billing" sub="What each school would pay for a year at today's student count">
      {q.error && !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d ? <SkeletonList /> : (
        <div className="stack">
          <Alert tone="info">These are estimates from active students and your prices. VidyaOS does not raise invoices or collect money from schools yet.</Alert>
          <div className="grid grid-2">
            <Stat label="Estimated per year, all active schools" value={inr(d.totalPaise)} sub={`${d.schools.reduce((s, r) => s + r.students, 0).toLocaleString('en-IN')} students`} />
            <Card title="Price per student per year (₹)">
              <form className="row-wrap" onSubmit={save} style={{ alignItems: 'flex-end' }}>
                {(['trial', 'standard', 'premium'] as const).map((p) => (
                  <div key={p} style={{ width: 110 }}>
                    <Field label={p[0]!.toUpperCase() + p.slice(1)} htmlFor={`price-${p}`}><Input id={`price-${p}`} type="number" min={0} step="0.01" value={form[p]} onChange={(e) => setForm({ ...form, [p]: e.target.value })} /></Field>
                  </div>
                ))}
                <Button type="submit" variant="primary" loading={busy}>Save prices</Button>
              </form>
            </Card>
          </div>
          <Card pad={false}>
            {mobile ? d.schools.map((r) => (
              <Link key={r.id} to={`/schools/${r.id}`} className="m-item"><span className="grow"><span className="t" style={{ display: 'block' }}>{r.name}</span><span className="s">{r.plan} · {r.students} students</span></span><span className="bold num">{inr(r.yearlyPaise)}</span></Link>
            )) : (
              <DataTable
                id="billing" title="Billing" rows={d.schools} rowKey={(r) => r.id} exportable={{ fileName: 'billing-estimate' }}
                columns={[
                  { key: 'school', header: 'School', required: true, sortBy: (r) => r.name, value: (r) => r.name, cell: (r) => <Link to={`/schools/${r.id}`} className="bold">{r.name}</Link> },
                  { key: 'plan', header: 'Plan', sortBy: (r) => r.plan, value: (r) => r.plan, cell: (r) => <Badge tone="brand">{r.plan}</Badge> },
                  { key: 'status', header: 'Status', sortBy: (r) => r.status, value: (r) => r.status, cell: (r) => <Badge tone={r.status === 'active' ? 'ok' : 'bad'}>{r.status}</Badge> },
                  { key: 'students', header: 'Students', align: 'right', sortBy: (r) => r.students, value: (r) => r.students, cell: (r) => r.students },
                  { key: 'ai', header: 'AI requests (month)', align: 'right', sortBy: (r) => r.aiRequests, value: (r) => r.aiRequests, cell: (r) => r.aiRequests },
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

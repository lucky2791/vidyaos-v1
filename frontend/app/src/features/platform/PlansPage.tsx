import { useAuth } from '@/lib/auth';
import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useIsMobile } from '@/lib/hooks';
import { fmtDateTime, inr, rupeesToPaise } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, SkeletonList, Switch, Tabs, Textarea, errorMessage, useToast } from '@/ui';
import { DataTable } from '@/ui/DataTable';
import { Page } from '@/layout/Shell';

interface Seller { name: string; gstin: string; address: string; state: string; sac: string }

interface Plan { excludedModules?: string[];
  key: string; name: string; tagline: string; features: string[]; pricePaise: number; minYearlyPaise: number; studentLimit: number | null;
  trialDays: number; isPublic: boolean; selfServe: boolean; popular: boolean; sort: number; schools: number;
}
interface Signup {
  id: string; createdAt: string; status: 'created' | 'provisioned'; planKey: string; cycle: string; students: number; amountPaise: number; gateway: string | null;
  schoolName: string; city: string; adminName: string; adminEmail: string; adminPhone: string; schoolCode: string | null;
}

export default function PlansPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'plans' | 'signups'>('plans');
  return (
    <Page title="Plans & sales" sub="What schools can buy, and who bought from the website">
      <div className="stack">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'plans' as const, label: 'Plans' }, ...(can('platform.website.view') ? [{ value: 'signups' as const, label: 'Website signups' }] : [])]} />
        {tab === 'plans' ? <Plans /> : <Signups />}
      </div>
    </Page>
  );
}

function Plans() {
  const { can } = useAuth();
  const edit = can('platform.billing.manage');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useApi<{ plans: Plan[]; gstPercent: number; modules: Record<string, string>; seller: Seller }>(['platform-plans'], '/platform/plans', undefined, { staleTime: 0 });
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const [gst, setGst] = useState<string | null>(null);
  const d = q.data;

  const saveGst = async (e: FormEvent) => {
    e.preventDefault();
    try { await api('/platform/gst', { method: 'PUT', body: { percent: Number(gst) } }); toast.ok('GST saved'); setGst(null); await qc.invalidateQueries({ queryKey: ['platform-plans'] }); }
    catch (e2) { toast.error(e2); }
  };

  if (!d) return q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <SkeletonList />;
  return (
    <>
      <div className="row-wrap between">
        <form className="row" onSubmit={saveGst}>
          <label htmlFor="gst" className="small muted">GST on website purchases (%)</label>
          <Input id="gst" disabled={!edit} type="number" min={0} max={40} step="0.01" style={{ width: 90 }} value={gst ?? String(d.gstPercent)} onChange={(e) => setGst(e.target.value)} />
          {gst !== null && <Button type="submit" size="sm" variant="primary">Save</Button>}
        </form>
        {edit && <Button variant="primary" icon={<Plus />} onClick={() => setEditing('new')}>New plan</Button>}
      </div>
      {d.plans.some((p) => p.isPublic && p.pricePaise === 0 && !p.selfServe) && (
        <Alert tone="info">A plan without a price shows “Contact us” or “Book demo” on the website. Set a price per student to sell it online.</Alert>
      )}
      <div className="grid grid-3">
        {d.plans.map((p) => (
          <Card key={p.key} title={<div className="row"><h2>{p.name}</h2>{p.popular && <Badge tone="brand">Most popular</Badge>}</div>}
            actions={edit && <Button size="sm" variant="ghost" icon={<Pencil />} onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>Edit</Button>}>
            <div className="col gap-12">
              <div><span style={{ fontSize: 24, fontWeight: 750 }}>{p.pricePaise ? inr(p.pricePaise) : p.trialDays ? 'Free' : '—'}</span>{p.pricePaise > 0 && <span className="small muted"> / student / year</span>}</div>
              <div className="row-wrap">
                <Badge tone={p.isPublic ? 'ok' : ''}>{p.isPublic ? 'On website' : 'Hidden'}</Badge>
                {p.trialDays > 0 && <Badge>{p.trialDays}-day trial</Badge>}
                {p.selfServe && <Badge tone="warn">Free start online</Badge>}
                {p.studentLimit && <Badge>up to {p.studentLimit} students</Badge>}
              </div>
              <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
              <div className="tiny subtle">{p.schools} school(s) on this plan · short name {p.key}</div>
            </div>
          </Card>
        ))}
      </div>
      {edit && <InvoiceDetails seller={d.seller} />}
      {editing && <PlanForm plan={editing === 'new' ? null : editing} modules={d.modules} onClose={() => setEditing(null)} />}
    </>
  );
}

function PlanForm({ plan, modules, onClose }: { plan: Plan | null; modules: Record<string, string>; onClose: () => void }) {
  const [excluded, setExcluded] = useState<string[]>(plan?.excludedModules ?? []);
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({
    key: plan?.key ?? '', name: plan?.name ?? '', tagline: plan?.tagline ?? '', features: plan?.features.join('\n') ?? '',
    price: plan ? String(plan.pricePaise / 100) : '', min: plan ? String(plan.minYearlyPaise / 100) : '', limit: plan?.studentLimit ? String(plan.studentLimit) : '',
    trialDays: String(plan?.trialDays ?? 0), sort: String(plan?.sort ?? 10), isPublic: plan?.isPublic ?? false, selfServe: plan?.selfServe ?? false, popular: plan?.popular ?? false,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    const body = { excludedModules: excluded,
      name: f.name, tagline: f.tagline, features: f.features.split('\n').map((s) => s.trim()).filter(Boolean),
      pricePaise: rupeesToPaise(f.price || '0'), minYearlyPaise: rupeesToPaise(f.min || '0'), studentLimit: f.limit ? Number(f.limit) : null,
      trialDays: Number(f.trialDays || 0), sort: Number(f.sort || 0), isPublic: f.isPublic, selfServe: f.selfServe, popular: f.popular,
    };
    try {
      await api(plan ? `/platform/plans/${plan.key}` : '/platform/plans', { method: plan ? 'PUT' : 'POST', body: plan ? body : { ...body, key: f.key } });
      toast.ok('Plan saved');
      await qc.invalidateQueries({ queryKey: ['platform-plans'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); setBusy(false); }
  };
  const input = (k: 'key' | 'name' | 'tagline' | 'price' | 'min' | 'limit' | 'trialDays' | 'sort', label: string, extra: Record<string, unknown> = {}, hint?: string) => (
    <Field label={label} htmlFor={`pl-${k}`} hint={hint}><Input id={`pl-${k}`} value={f[k]} onChange={(e) => set(k, e.target.value)} {...extra} /></Field>
  );
  const toggle = (k: 'isPublic' | 'selfServe' | 'popular', label: string, hint: string) => (
    <div className="row gap-12"><Switch label={label} checked={f[k]} onChange={(v) => set(k, v)} /><div><div className="bold small">{label}</div><div className="tiny muted">{hint}</div></div></div>
  );

  return (
    <Modal open wide onClose={onClose} title={plan ? `Edit ${plan.name}` : 'New plan'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="plan-form" loading={busy}>Save plan</Button></>}>
      <form id="plan-form" className="form-grid" onSubmit={submit}>
        {err && <div className="full"><Alert tone="bad">{err}</Alert></div>}
        {input('name', 'Plan name', { required: true, minLength: 2 })}
        {input('key', 'Short name', { required: true, pattern: '[a-z0-9_]{2,30}', disabled: !!plan }, 'Small letters; cannot be changed later.')}
        <div className="full">{input('tagline', 'One line about it', { maxLength: 120 })}</div>
        {input('price', 'Price per student per year (₹)', { type: 'number', min: 0, step: '0.01' }, 'Before GST. Monthly = one tenth of the year.')}
        {input('min', 'Minimum per year (₹)', { type: 'number', min: 0, step: '0.01' })}
        {input('limit', 'Student limit', { type: 'number', min: 1 }, 'Empty = no limit.')}
        {input('trialDays', 'Free trial days', { type: 'number', min: 0, max: 365 })}
        {input('sort', 'Order on the website', { type: 'number', min: 0 })}
        <div className="full"><Field label="Features, one per line" htmlFor="pl-features"><Textarea id="pl-features" rows={5} value={f.features} onChange={(e) => set('features', e.target.value)} /></Field></div>
        <div className="full col gap-12">
          {toggle('isPublic', 'Show on website', 'People can see this plan.')}
          {toggle('selfServe', 'Allow free start online', 'Only for a free plan with trial days: a school is created without payment. Anyone can use this.')}
          {toggle('popular', 'Mark as most popular', 'Highlights this plan.')}
        </div>
        <div className="full">
          <div className="bold small">Included parts of the product</div>
          <div className="row-wrap gap-12 mt-4">
            {Object.entries(modules).map(([key, label]) => (
              <label key={key} className="check"><input type="checkbox" checked={!excluded.includes(key)} onChange={(e) => setExcluded((x) => (e.target.checked ? x.filter((k) => k !== key) : [...x, key]))} /><span className="small">{label}</span></label>
            ))}
          </div>
        </div>
      </form>
    </Modal>
  );
}

function Signups() {
  const mobile = useIsMobile();
  const q = useApi<Signup[]>(['platform-signups'], '/platform/signups', undefined, { staleTime: 0 });
  if (!q.data) return q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <SkeletonList />;
  if (!q.data.length) return <Card pad={false}><Empty title="No signups yet">Purchases from the website appear here.</Empty></Card>;
  const state = (s: Signup) => (s.status === 'provisioned' ? (s.amountPaise ? 'Paid' : 'Free start') : 'Not completed');
  return (
    <Card pad={false}>
      {mobile ? q.data.map((s) => (
        <div key={s.id} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{s.schoolName}</div><div className="s">{s.city} · {s.planKey} · {s.adminPhone}</div></div><div className="right"><div className="bold num">{inr(s.amountPaise)}</div><Badge tone={s.status === 'provisioned' ? 'ok' : 'warn'}>{state(s)}</Badge></div></div>
      )) : (
        <DataTable
          id="signups" title="Website signups" rows={q.data} rowKey={(s) => s.id} exportable={{ fileName: 'website-signups' }}
          columns={[
            { key: 'when', header: 'When', required: true, sortBy: (s) => s.createdAt, value: (s) => fmtDateTime(s.createdAt), cell: (s) => <span className="nowrap small">{fmtDateTime(s.createdAt)}</span> },
            { key: 'school', header: 'School', sortBy: (s) => s.schoolName, value: (s) => `${s.schoolName}, ${s.city}`, cell: (s) => <><div className="bold">{s.schoolName}</div><div className="tiny muted">{s.city}{s.schoolCode ? ` · ${s.schoolCode}` : ''}</div></> },
            { key: 'contact', header: 'Contact', value: (s) => `${s.adminName} ${s.adminEmail} ${s.adminPhone}`, cell: (s) => <><div className="small">{s.adminName}</div><div className="tiny muted">{s.adminEmail} · {s.adminPhone}</div></> },
            { key: 'plan', header: 'Plan', value: (s) => `${s.planKey} (${s.cycle})`, cell: (s) => <><Badge tone="brand">{s.planKey}</Badge><div className="tiny muted">{s.cycle} · {s.students} students</div></> },
            { key: 'amount', header: 'Amount', align: 'right', sortBy: (s) => s.amountPaise, value: (s) => s.amountPaise / 100, cell: (s) => <><span className="bold">{inr(s.amountPaise)}</span>{s.gateway === 'mock' && <div className="tiny muted">test payment</div>}</> },
            { key: 'status', header: 'Status', sortBy: (s) => state(s), value: (s) => state(s), cell: (s) => <Badge tone={s.status === 'provisioned' ? 'ok' : 'warn'}>{state(s)}</Badge> },
          ]}
        />
      )}
    </Card>
  );
}

/** Printed on tax invoices for plan payments. No invoice is made until a GSTIN is saved. */
function InvoiceDetails({ seller }: { seller: Seller }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState<Seller>(seller);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try { await api('/platform/billing-profile', { method: 'PUT', body: f }); toast.ok('Invoice details saved'); await qc.invalidateQueries({ queryKey: ['platform-plans'] }); } catch (x) { toast.error(x); }
  };
  const field = (key: keyof Seller, label: string, hint?: string) => (
    <Field label={label} htmlFor={`seller-${key}`} hint={hint}><Input id={`seller-${key}`} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} /></Field>
  );
  return (
    <Card title="Tax invoice details">
      <form className="form-grid" onSubmit={save}>
        {field('name', 'Company name')}
        {field('gstin', 'GSTIN', 'Without it no tax invoice is issued.')}
        <div className="full">{field('address', 'Registered address')}</div>
        {field('state', 'State', 'Decides CGST and SGST, or IGST.')}
        {field('sac', 'SAC code', 'Ask your accountant.')}
        <div className="full row" style={{ justifyContent: 'flex-end' }}><Button type="submit" variant="primary">Save details</Button></div>
      </form>
    </Card>
  );
}

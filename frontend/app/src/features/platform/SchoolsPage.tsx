import { useState, type FormEvent } from 'react';
import { Building2, Pause, Play, Plus, Search } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useDebounced, useIsMobile } from '@/lib/hooks';
import { fmtDate, inrShort } from '@/lib/format';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, SkeletonList, Stat, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { DataTable } from '@/ui/DataTable';

/** Ethersoftex platform console: all tenant schools, onboarding, suspend/plan. */
export default function SchoolsPage() {
  const mobile = useIsMobile();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const billing = can('platform.billing.manage');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const res = useApi<any[]>(['platform-schools', dq], '/platform/schools', { q: dq });
  const [adding, setAdding] = useState(false);
  const plans = useApi<{ plans: { key: string; name: string }[] }>(['platform-plans'], '/platform/plans');
  const items = res.data ?? [];
  const navigate = useNavigate();
  const { ask, dialog } = useConfirm();
  const suspend = async (s: { id: string; name: string }) => {
    if (!(await ask({ title: `Suspend ${s.name}?`, body: 'Nobody from this school (staff or parents) can sign in until you activate it again. No data is deleted.', confirm: 'Suspend school', danger: true }))) return;
    await update(s.id, { status: 'suspended' });
  };
  const update = async (id: string, body: Record<string, string>) => {
    try { await api(`/platform/schools/${id}`, { method: 'PATCH', body }); toast.ok('School updated'); void qc.invalidateQueries({ queryKey: ['platform-schools'] }); } catch (e) { toast.error(e); }
  };
  const totals = items.reduce((t, s) => ({ students: t.students + s.students, staff: t.staff + s.staff, collected: t.collected + s.collected30dPaise }), { students: 0, staff: 0, collected: 0 });

  return (
    <Page title="Schools" sub="All tenants on the VidyaOS platform" actions={can('platform.schools.add') && <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Onboard school</Button>}>
      {dialog}
      <div className="stack">
        <div className={mobile ? 'm-kpis' : 'grid grid-4'}>
          <Stat icon={<Building2 />} label="Schools" value={items.length} sub={`${items.filter((s) => s.status === 'active').length} active`} />
          <Stat label="Students" value={totals.students.toLocaleString('en-IN')} />
          {!mobile && <Stat label="Staff accounts" value={totals.staff} />}
          {!mobile && <Stat label="Fees processed (30 days)" value={inrShort(totals.collected)} />}
        </div>
        <Card pad={false}>
          <div className="toolbar"><div className="input-icon"><Search /><Input placeholder="Search by name or code" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search schools" /></div></div>
          {res.error && !res.data ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : !res.data ? <SkeletonList /> : items.length === 0 ? <Empty title="No schools" /> : mobile ? (
            <div>{items.map((s) => (
              <Link key={s.id} to={`/schools/${s.id}`} className="m-item">
                <span className="m-icon"><Building2 /></span>
                <div className="grow"><div className="t">{s.name}</div><div className="s">{s.code} · {s.city} · {s.students} students</div></div>
                <Badge tone={s.status === 'active' ? 'ok' : 'bad'}>{s.status}</Badge>
              </Link>
            ))}</div>
          ) : (
            <DataTable
              id="schools" title="Schools" rows={items} rowKey={(s) => s.id} onRowClick={(s) => navigate(`/schools/${s.id}`)}
              exportable={{ fileName: 'schools' }}
              columns={[
                { key: 'school', header: 'School', required: true, sortBy: (s) => s.name, value: (s) => s.name, cell: (s) => <><div className="bold">{s.name}</div><div className="tiny muted">{s.city}, {s.state} · {s.board}</div></> },
                { key: 'code', header: 'Code', sortBy: (s) => s.code, value: (s) => s.code, cell: (s) => <span className="mono">{s.code}</span> },
                { key: 'plan', header: 'Plan', sortBy: (s) => s.plan, value: (s) => s.plan, cell: (s) => !billing ? <span className="small">{s.plan}</span> : <Select value={s.plan} onClick={(e) => e.stopPropagation()} onChange={(e) => update(s.id, { plan: e.target.value })} aria-label="Plan" style={{ height: 32, width: 120 }}>{plans.data?.plans.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</Select> },
                { key: 'students', header: 'Students', align: 'right', sortBy: (s) => s.students, value: (s) => s.students, cell: (s) => s.students },
                { key: 'staff', header: 'Staff', align: 'right', sortBy: (s) => s.staff, value: (s) => s.staff, cell: (s) => s.staff },
                { key: 'fees', header: 'Fees (30d)', align: 'right', sortBy: (s) => Number(s.collected30dPaise), value: (s) => Number(s.collected30dPaise) / 100, cell: (s) => inrShort(s.collected30dPaise) },
                { key: 'since', header: 'Since', sortBy: (s) => s.createdAt, value: (s) => fmtDate(s.createdAt), cell: (s) => <span className="small">{fmtDate(s.createdAt)}</span> },
                { key: 'status', header: 'Status', sortBy: (s) => s.status, value: (s) => s.status, cell: (s) => <Badge tone={s.status === 'active' ? 'ok' : 'bad'}>{s.status}</Badge> },
                { key: 'actions', header: 'Actions', required: true, cell: (s) => !billing ? null : s.status === 'active' ? <Button size="sm" variant="ghost" icon={<Pause />} onClick={(e) => { e.stopPropagation(); void suspend(s); }}>Suspend</Button> : <Button size="sm" variant="ghost" icon={<Play />} onClick={(e) => { e.stopPropagation(); void update(s.id, { status: 'active' }); }}>Activate</Button> },
              ]}
            />
          )}
        </Card>
      </div>
      {adding && <Onboard onClose={() => setAdding(false)} />}
    </Page>
  );
}

function Onboard({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const y = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  const [f, setF] = useState({ name: '', code: '', board: 'CBSE', city: '', state: 'Uttar Pradesh', plan: 'trial', feeCollection: 'later', adminName: '', adminEmail: '', adminPassword: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/platform/schools', { body: {
        name: f.name, code: f.code, board: f.board, city: f.city, state: f.state, plan: f.plan, feeCollection: f.feeCollection,
        admin: { name: f.adminName, email: f.adminEmail, password: f.adminPassword },
        academicYear: { name: `${y}-${String((y + 1) % 100).padStart(2, '0')}`, startsOn: `${y}-04-01`, endsOn: `${y + 1}-03-31` },
      } });
      toast.ok(`${f.name} is live. The admin can sign in now.`);
      void qc.invalidateQueries({ queryKey: ['platform-schools'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} wide title="Onboard a new school" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="onboard" loading={busy}>Create school</Button></>}>
      <form id="onboard" className="form-grid" onSubmit={submit}>
        {err && <div className="full"><Alert tone="bad">{err}</Alert></div>}
        <Field label="School name" className="full" htmlFor="o-name"><Input id="o-name" value={f.name} onChange={set('name')} required /></Field>
        <Field label="Code" hint="3–20 letters/digits, e.g. DPS-LKO" htmlFor="o-code"><Input id="o-code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} required pattern="[A-Za-z0-9-]{3,20}" /></Field>
        <Field label="Plan" htmlFor="o-plan"><Select id="o-plan" value={f.plan} onChange={set('plan')}><option value="trial">Trial</option><option value="standard">Standard</option><option value="premium">Premium</option></Select></Field>
        <Field label="Fee payment" htmlFor="o-fees" hint="What the school wants; it can change this later."><Select id="o-fees" value={f.feeCollection} onChange={set('feeCollection')}><option value="razorpay">Online, school's own Razorpay</option><option value="counter">Fee counter only</option><option value="later">Decide later</option></Select></Field>
        <Field label="Board" htmlFor="o-board"><Select id="o-board" value={f.board} onChange={set('board')}>{['CBSE', 'ICSE', 'UP Board', 'State Board'].map((b) => <option key={b}>{b}</option>)}</Select></Field>
        <Field label="City" htmlFor="o-city"><Input id="o-city" value={f.city} onChange={set('city')} required /></Field>
        <div className="full label" style={{ marginTop: 8 }}>School admin account</div>
        <Field label="Admin name" htmlFor="o-an"><Input id="o-an" value={f.adminName} onChange={set('adminName')} required /></Field>
        <Field label="Admin email" htmlFor="o-ae"><Input id="o-ae" type="email" value={f.adminEmail} onChange={set('adminEmail')} required /></Field>
        <Field label="Initial password" hint="At least 8 characters; ask them to change it." htmlFor="o-ap"><Input id="o-ap" type="text" value={f.adminPassword} onChange={set('adminPassword')} required minLength={8} /></Field>
      </form>
    </Modal>
  );
}

import { useState, type FormEvent } from 'react';
import { Building2, Pause, Play, Plus, Search } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useDebounced, useIsMobile } from '@/lib/hooks';
import { fmtDate, inrShort } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, SkeletonList, Stat, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

/** Ethersoftex platform console: all tenant schools, onboarding, suspend/plan. */
export default function SchoolsPage() {
  const mobile = useIsMobile();
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const res = useApi<any[]>(['platform-schools', dq], '/platform/schools', { q: dq });
  const [adding, setAdding] = useState(false);
  const items = res.data ?? [];
  const update = async (id: string, body: Record<string, string>) => {
    try { await api(`/platform/schools/${id}`, { method: 'PATCH', body }); toast.ok('School updated'); void qc.invalidateQueries({ queryKey: ['platform-schools'] }); } catch (e) { toast.error(e); }
  };
  const totals = items.reduce((t, s) => ({ students: t.students + s.students, staff: t.staff + s.staff, collected: t.collected + s.collected30dPaise }), { students: 0, staff: 0, collected: 0 });

  return (
    <Page title="Schools" sub="All tenants on the VidyaOS platform" actions={<Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Onboard school</Button>}>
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
              <div key={s.id} className="m-item" style={{ cursor: 'default' }}>
                <span className="m-icon"><Building2 /></span>
                <div className="grow"><div className="t">{s.name}</div><div className="s">{s.code} · {s.city} · {s.students} students</div></div>
                <Badge tone={s.status === 'active' ? 'ok' : 'bad'}>{s.status}</Badge>
              </div>
            ))}</div>
          ) : (
            <table className="table">
              <thead><tr><th>School</th><th>Code</th><th>Plan</th><th className="t-right">Students</th><th className="t-right">Staff</th><th className="t-right">Fees (30d)</th><th>Since</th><th>Status</th><th /></tr></thead>
              <tbody>{items.map((s) => (
                <tr key={s.id}>
                  <td><div className="bold">{s.name}</div><div className="tiny muted">{s.city}, {s.state} · {s.board}</div></td>
                  <td className="mono">{s.code}</td>
                  <td><Select value={s.plan} onChange={(e) => update(s.id, { plan: e.target.value })} aria-label="Plan" style={{ height: 32, width: 120 }}><option value="trial">Trial</option><option value="standard">Standard</option><option value="premium">Premium</option></Select></td>
                  <td className="t-right num">{s.students}</td><td className="t-right num">{s.staff}</td><td className="t-right num">{inrShort(s.collected30dPaise)}</td>
                  <td className="small">{fmtDate(s.createdAt)}</td>
                  <td><Badge tone={s.status === 'active' ? 'ok' : 'bad'}>{s.status}</Badge></td>
                  <td>{s.status === 'active' ? <Button size="sm" variant="ghost" icon={<Pause />} onClick={() => update(s.id, { status: 'suspended' })}>Suspend</Button> : <Button size="sm" variant="ghost" icon={<Play />} onClick={() => update(s.id, { status: 'active' })}>Activate</Button>}</td>
                </tr>
              ))}</tbody>
            </table>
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
  const [f, setF] = useState({ name: '', code: '', board: 'CBSE', city: '', state: 'Uttar Pradesh', plan: 'trial', adminName: '', adminEmail: '', adminPassword: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/platform/schools', { body: {
        name: f.name, code: f.code, board: f.board, city: f.city, state: f.state, plan: f.plan,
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

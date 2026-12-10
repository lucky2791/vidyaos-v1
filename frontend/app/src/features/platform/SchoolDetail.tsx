import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { IndianRupee, KeyRound, Pencil, UserPlus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, inr, rupeesToPaise, timeAgo, todayLocal } from '@/lib/format';
import { Alert, Avatar, Badge, Button, Card, ErrorState, Field, Input, Modal, Select, SkeletonList, Stat, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { PasswordOnce } from './PasswordOnce';

interface Admin { id: string; name: string; email: string | null; phone: string | null; status: 'active' | 'disabled'; lastLoginAt: string | null }
interface School {
  id: string; code: string; name: string; board: string; city: string | null; state: string | null; address: string | null; phone: string | null; email: string | null;
  plan: string; status: string; paidUntil: string | null; createdAt: string; admins: Admin[];
  usage: { students: number; staff: number; parents: number; signedIn7d: number; collected30dPaise: number; circulars30d: number; attendanceDays30d: number; aiRequests: number };
}

export default function SchoolDetail() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const manage = can('platform.schools.manage');
  const billing = can('platform.billing.manage');
  const { ask, dialog } = useConfirm();
  const [modal, setModal] = useState<'edit' | 'admin' | 'payment' | null>(null);
  const [password, setPassword] = useState<{ who: string; password: string } | null>(null);
  const q = useApi<School>(['platform-school', id], `/platform/schools/${id}`, undefined, { staleTime: 0 });
  const s = q.data;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['platform-school', id] });

  const setPaidUntil = async (value: string) => {
    try { await api(`/platform/schools/${id}`, { method: 'PATCH', body: { paidUntil: value || null } }); toast.ok('Paid-until date saved'); refresh(); }
    catch (e) { toast.error(e); }
  };
  const reset = async (a: Admin) => {
    if (!(await ask({ title: `Reset password for ${a.name}?`, body: 'They are signed out everywhere and must use the new password.', confirm: 'Reset password' }))) return;
    try { const r = await api<{ tempPassword: string }>(`/platform/schools/${id}/admins/${a.id}/reset-password`, { method: 'POST' }); setPassword({ who: a.name, password: r.tempPassword }); }
    catch (e) { toast.error(e); }
  };
  const setStatus = async (a: Admin) => {
    const status = a.status === 'active' ? 'disabled' : 'active';
    if (status === 'disabled' && !(await ask({ title: `Disable ${a.name}?`, body: 'They can no longer sign in.', confirm: 'Disable', danger: true }))) return;
    try { await api(`/platform/schools/${id}/admins/${a.id}`, { method: 'PATCH', body: { status } }); refresh(); } catch (e) { toast.error(e); }
  };

  if (!s) return <Page title="School" back="/home">{q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <SkeletonList />}</Page>;
  const u = s.usage;

  return (
    <Page title={s.name} back="/home" sub={`${s.code} · ${[s.city, s.state].filter(Boolean).join(', ')} · ${s.board} · since ${fmtDate(s.createdAt)}`}
      actions={manage && <Button icon={<Pencil />} onClick={() => setModal('edit')}>Edit profile</Button>}>
      <div className="stack">
        <div className="row-wrap"><Badge tone="brand">{s.plan}</Badge><Badge tone={s.status === 'active' ? 'ok' : 'bad'}>{s.status}</Badge></div>
        <Card title="Plan period" actions={billing && <Button size="sm" icon={<IndianRupee />} onClick={() => setModal('payment')}>Record payment</Button>}>
          <div className="row-wrap gap-12">
            <label className="small" htmlFor="paid-until">Paid until</label>
            <input id="paid-until" type="date" disabled={!billing} className="input" style={{ maxWidth: 190 }} key={s.paidUntil ?? 'none'} defaultValue={s.paidUntil ?? ''} onBlur={(e) => { if (e.target.value !== (s.paidUntil ?? '')) void setPaidUntil(e.target.value); }} />
            <span className="tiny muted">Empty means no end date. For money received outside the app use "Record payment": it moves this date and goes into your books.</span>
          </div>
        </Card>
        <div className="grid grid-4">
          <Stat label="Students" value={u.students.toLocaleString('en-IN')} sub={`${u.parents.toLocaleString('en-IN')} parent logins`} />
          <Stat label="Staff" value={u.staff} sub={`${u.signedIn7d} people signed in this week`} />
          <Stat label="Fees collected (30 days)" value={inr(u.collected30dPaise)} />
          <Stat label="Use in 30 days" value={`${u.attendanceDays30d} days`} sub={`attendance marked · ${u.circulars30d} circulars · ${u.aiRequests} AI requests this month`} />
        </div>
        <Card title="Contact">
          <div className="small">{s.address ?? <span className="muted">No address</span>}</div>
          <div className="small muted mt-4">{[s.phone, s.email].filter(Boolean).join(' · ') || 'No phone or email'}</div>
        </Card>
        <Card title="School administrators" pad={false} actions={manage && <Button size="sm" icon={<UserPlus />} onClick={() => setModal('admin')}>Add admin</Button>}>
          {s.admins.map((a) => (
            <div key={a.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
              <Avatar name={a.name} />
              <div className="grow" style={{ minWidth: 180 }}>
                <div className="t">{a.name}{a.status === 'disabled' && <> <Badge>disabled</Badge></>}</div>
                <div className="s">{a.email ?? a.phone} · {a.lastLoginAt ? `signed in ${timeAgo(a.lastLoginAt)}` : 'never signed in'}</div>
              </div>
              {manage && (
                <div className="row">
                  <Button size="sm" icon={<KeyRound />} onClick={() => reset(a)}>Reset password</Button>
                  <Button size="sm" variant="ghost" onClick={() => setStatus(a)}>{a.status === 'active' ? 'Disable' : 'Enable'}</Button>
                </div>
              )}
            </div>
          ))}
        </Card>
      </div>
      {modal === 'payment' && <OfflinePayment school={s} onClose={() => setModal(null)} onSaved={(until) => { setModal(null); refresh(); toast.ok(`Payment recorded. Paid until ${fmtDate(until)}`); }} />}
      {modal === 'edit' && <EditSchool school={s} onClose={() => setModal(null)} onSaved={() => { setModal(null); refresh(); toast.ok('School profile saved'); }} />}
      {modal === 'admin' && <PersonForm title="Add school administrator" path={`/platform/schools/${id}/admins`} onClose={() => setModal(null)} onSaved={(who, pw) => { setModal(null); refresh(); setPassword({ who, password: pw }); }} />}
      <PasswordOnce value={password} onClose={() => setPassword(null)} />
      {dialog}
    </Page>
  );
}

function OfflinePayment({ school, onClose, onSaved }: { school: School; onClose: () => void; onSaved: (until: string) => void }) {
  const plans = useApi<{ plans: { key: string; name: string }[]; gstPercent: number }>(['platform-plans'], '/platform/plans');
  const [f, setF] = useState({ plan: school.plan, cycle: 'yearly', students: String(school.usage.students || 1), amount: '', method: 'bank_transfer', reference: '', paidOn: todayLocal() });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [key]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await api<{ paidUntil: string }>(`/platform/schools/${school.id}/payments`, {
        body: { plan: f.plan, cycle: f.cycle, students: Number(f.students), amountPaise: rupeesToPaise(f.amount), method: f.method, reference: f.reference, paidOn: f.paidOn },
      });
      onSaved(r.paidUntil);
    } catch (e2) { setErr(errorMessage(e2)); setBusy(false); }
  };
  return (
    <Modal open wide onClose={onClose} title="Record plan payment" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="op-form" loading={busy}>Record</Button></>}>
      <form id="op-form" className="form-grid" onSubmit={submit}>
        {err && <div className="full"><Alert tone="bad">{err}</Alert></div>}
        <Field label="Plan" htmlFor="op-plan"><Select id="op-plan" value={f.plan} onChange={set('plan')}>{(plans.data?.plans ?? []).map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</Select></Field>
        <Field label="Paid for" htmlFor="op-cycle"><Select id="op-cycle" value={f.cycle} onChange={set('cycle')}><option value="yearly">One year</option><option value="monthly">One month</option></Select></Field>
        <Field label="Students" htmlFor="op-students"><Input id="op-students" type="number" min={1} required value={f.students} onChange={set('students')} /></Field>
        <Field label="Amount received (₹)" htmlFor="op-amount" hint={`GST ${plans.data?.gstPercent ?? ''}% is taken to be included.`}><Input id="op-amount" inputMode="decimal" required value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Method" htmlFor="op-method"><Select id="op-method" value={f.method} onChange={set('method')}><option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option><option value="upi">UPI</option><option value="cash">Cash</option></Select></Field>
        <Field label="Reference" htmlFor="op-ref"><Input id="op-ref" required={f.method !== 'cash'} value={f.reference} onChange={set('reference')} /></Field>
        <Field label="Received on" htmlFor="op-date"><Input id="op-date" type="date" max={todayLocal()} required value={f.paidOn} onChange={set('paidOn')} /></Field>
      </form>
    </Modal>
  );
}

function EditSchool({ school, onClose, onSaved }: { school: School; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: school.name, board: school.board, city: school.city ?? '', state: school.state ?? '', address: school.address ?? '', phone: school.phone ?? '', email: school.email ?? '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api(`/platform/schools/${school.id}`, { method: 'PUT', body: f }); onSaved(); }
    catch (e2) { setErr(errorMessage(e2)); setBusy(false); }
  };
  const field = (key: keyof typeof f, label: string, required = false) => (
    <Field label={label} htmlFor={`s-${key}`}><Input id={`s-${key}`} value={f[key]} required={required} onChange={(e) => setF({ ...f, [key]: e.target.value })} /></Field>
  );
  return (
    <Modal open wide onClose={onClose} title="Edit school profile" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="school-form" loading={busy}>Save</Button></>}>
      <form id="school-form" className="form-grid" onSubmit={submit}>
        {err && <div className="full"><Alert tone="bad">{err}</Alert></div>}
        {field('name', 'School name', true)}{field('board', 'Board', true)}{field('city', 'City')}{field('state', 'State')}{field('phone', 'Phone')}{field('email', 'Email')}
        <div className="full">{field('address', 'Address')}</div>
      </form>
    </Modal>
  );
}

export function PersonForm({ title, path, roles, onClose, onSaved }: { title: string; path: string; roles?: { key: string; name: string; can: string }[]; onClose: () => void; onSaved: (who: string, password: string) => void }) {
  const [f, setF] = useState({ name: '', email: '', phone: '' });
  const [role, setRole] = useState('support');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { const r = await api<{ tempPassword: string }>(path, { body: { name: f.name, email: f.email, phone: f.phone || undefined, ...(roles ? { role } : {}) } }); onSaved(f.name, r.tempPassword); }
    catch (e2) { setErr(errorMessage(e2)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={title} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="person-form" loading={busy}>Add</Button></>}>
      <form id="person-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Name" htmlFor="pf-name"><Input id="pf-name" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email" htmlFor="pf-email" hint="Used to sign in."><Input id="pf-email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Mobile (optional)" htmlFor="pf-phone"><Input id="pf-phone" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        {roles && <Field label="Role" htmlFor="pf-role" hint={roles.find((r) => r.key === role)?.can}><Select id="pf-role" value={role} onChange={(e) => setRole(e.target.value)}>{roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</Select></Field>}
      </form>
    </Modal>
  );
}

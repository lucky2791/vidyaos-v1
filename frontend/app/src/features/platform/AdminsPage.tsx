import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, Pencil, UserPlus } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { timeAgo } from '@/lib/format';
import { Alert, Avatar, Badge, Button, Card, ErrorState, Field, Input, Modal, Select, SkeletonList, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { PasswordOnce } from './PasswordOnce';
import { PersonForm } from './SchoolDetail';

interface Admin { id: string; name: string; email: string; phone: string | null; role: string; roleName: string; status: 'active' | 'disabled'; lastLoginAt: string | null; me: boolean }

/** What each role opens. The server holds the same list and enforces it. */
const ROLES = [
  { key: 'owner', name: 'Super Admin', can: 'Everything, including adding and removing platform admins.' },
  { key: 'support', name: 'Support', can: 'Onboard and manage schools and their admins, announcements, audit log, system health.' },
  { key: 'sales', name: 'Sales', can: 'Onboard schools, website enquiries and signups.' },
  { key: 'accounts', name: 'Accounts', can: 'Plans, billing, payments, GST, paid-until dates and suspension, audit log.' },
  { key: 'technical', name: 'Technical', can: 'Integrations, system health, audit log.' },
  { key: 'viewer', name: 'Viewer', can: 'Can look at schools, billing, website, audit and health; changes nothing.' },
];

export default function AdminsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const q = useApi<Admin[]>(['platform-admins'], '/platform/admins', undefined, { staleTime: 0 });
  const { reload } = useAuth();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Admin | null>(null);
  const [password, setPassword] = useState<{ who: string; password: string } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['platform-admins'] });

  const setRole = async (a: Admin, role: string) => {
    const next = ROLES.find((r) => r.key === role)!;
    if (!(await ask({ title: `Make ${a.name} ${next.name}?`, body: next.can, confirm: 'Change role' }))) return;
    try { await api(`/platform/admins/${a.id}/role`, { method: 'PUT', body: { role } }); toast.ok('Role changed'); refresh(); } catch (e) { toast.error(e); }
  };
  const reset = async (a: Admin) => {
    if (!(await ask({ title: `Reset password for ${a.name}?`, body: 'They are signed out everywhere.', confirm: 'Reset password' }))) return;
    try { const r = await api<{ tempPassword: string }>(`/platform/admins/${a.id}/reset-password`, { method: 'POST' }); setPassword({ who: a.name, password: r.tempPassword }); }
    catch (e) { toast.error(e); }
  };
  const setStatus = async (a: Admin) => {
    const status = a.status === 'active' ? 'disabled' : 'active';
    if (!(await ask({ title: `${status === 'active' ? 'Enable' : 'Disable'} ${a.name}?`, body: status === 'active' ? 'They can sign in and manage every school again.' : 'They can no longer sign in.', confirm: status === 'active' ? 'Enable' : 'Disable', danger: status === 'disabled' }))) return;
    try { await api(`/platform/admins/${a.id}`, { method: 'PATCH', body: { status } }); refresh(); } catch (e) { toast.error(e); }
  };

  return (
    <Page title="Platform admins" sub="People who can manage every school" actions={<Button variant="primary" icon={<UserPlus />} onClick={() => setAdding(true)}>Add admin</Button>}>
      <div className="stack" style={{ maxWidth: 760 }}>
        <Alert tone="warn">A platform admin can reach every school's settings and the integration keys. Add only people who need it.</Alert>
        <Card pad={false}>
          {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={3} /> : q.data.map((a) => (
            <div key={a.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
              <Avatar name={a.name} />
              <div className="grow" style={{ minWidth: 180 }}>
                <div className="t">{a.name} <Badge tone={a.role === 'owner' ? 'brand' : ''}>{a.roleName}</Badge> {a.me && <Badge tone="brand">you</Badge>} {a.status === 'disabled' && <Badge>disabled</Badge>}</div>
                <div className="s">{a.email}{a.phone ? ` · ${a.phone}` : ''} · {a.lastLoginAt ? `signed in ${timeAgo(a.lastLoginAt)}` : 'never signed in'}</div>
              </div>
              <Button size="sm" variant="ghost" icon={<Pencil />} onClick={() => setEditing(a)} aria-label={`Edit ${a.name}`}>Edit</Button>
              {!a.me && (
                <div className="row-wrap">
                  <Select value={a.role} aria-label={`Role of ${a.name}`} style={{ height: 32, width: 140 }} onChange={(e) => void setRole(a, e.target.value)}>{ROLES.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</Select>
                  <Button size="sm" icon={<KeyRound />} onClick={() => reset(a)}>Reset password</Button>
                  <Button size="sm" variant="ghost" onClick={() => setStatus(a)}>{a.status === 'active' ? 'Disable' : 'Enable'}</Button>
                </div>
              )}
            </div>
          ))}
        </Card>
      </div>
      {adding && <PersonForm title="Add platform admin" path="/platform/admins" roles={ROLES} onClose={() => setAdding(false)} onSaved={(who, pw) => { setAdding(false); refresh(); setPassword({ who, password: pw }); }} />}
      {editing && <EditAdmin admin={editing} onClose={() => setEditing(null)} onSaved={() => { if (editing.me) void reload(); setEditing(null); refresh(); toast.ok('Details saved'); }} />}
      <PasswordOnce value={password} onClose={() => setPassword(null)} />
      {dialog}
    </Page>
  );
}

function EditAdmin({ admin, onClose, onSaved }: { admin: Admin; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: admin.name, email: admin.email, phone: admin.phone ?? '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api(`/platform/admins/${admin.id}`, { method: 'PUT', body: { name: f.name, email: f.email, phone: f.phone || undefined } }); onSaved(); }
    catch (e2) { setErr(errorMessage(e2)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`Edit ${admin.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="admin-form" loading={busy}>Save</Button></>}>
      <form id="admin-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Name" htmlFor="ea-name"><Input id="ea-name" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email" htmlFor="ea-email" hint="Used to sign in. A new address applies from the next sign-in."><Input id="ea-email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Mobile (optional)" htmlFor="ea-phone"><Input id="ea-phone" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      </form>
    </Modal>
  );
}

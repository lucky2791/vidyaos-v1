import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { KeyRound, Pencil, Plus, Search, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useDebounced, useIsMobile, useSearchState } from '@/lib/hooks';
import { timeAgo } from '@/lib/format';
import { Alert, Avatar, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Pager, Select, SkeletonList, Tabs, Textarea, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { DataTable, allPages } from '@/ui/DataTable';

export default function StaffPage() {
  const [f, setF] = useSearchState({ tab: 'staff', q: '', roleId: '', page: '1' });
  return (
    <Page title="Staff & roles" sub="Who can sign in, and what each role may do">
      <div className="stack">
        <Tabs value={f.tab as 'staff' | 'roles'} onChange={(v) => setF({ tab: v })} items={[{ value: 'staff', label: 'Staff' }, { value: 'roles', label: 'Roles & permissions' }]} />
        {f.tab === 'roles' ? <Roles /> : <Staff f={f} setF={setF} />}
      </div>
    </Page>
  );
}

function Staff({ f, setF }: { f: Record<string, string>; setF: (p: Record<string, string>) => void }) {
  const { can, me } = useAuth();
  const mobile = useIsMobile();
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState(f.q);
  const dq = useDebounced(q);
  useEffect(() => { if (dq !== f.q) setF({ q: dq, page: '1' }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const page = Number(f.page) || 1;
  const params = { q: f.q, roleId: f.roleId, page, pageSize: 25 };
  const res = useApi<any>(['users', params], '/users', params, { keep: true });
  const roles = useApi<any[]>(['roles'], '/roles');
  const [editing, setEditing] = useState<any | null>(null);
  const [temp, setTemp] = useState<{ name: string; password: string } | null>(null);
  const items: any[] = res.data?.items ?? [];

  const reset = async (u: any) => {
    if (!(await confirm.ask({ title: `Reset password for ${u.name}?`, body: 'They will be signed out on all devices and must use the new temporary password.', confirm: 'Reset password' }))) return;
    try { const r = await api(`/users/${u.id}/reset-password`, { method: 'POST' }); setTemp({ name: u.name, password: r.tempPassword }); } catch (e) { toast.error(e); }
  };

  return (
    <>
      <Card pad={false}>
        <div className="toolbar">
          <div className="input-icon"><Search /><Input placeholder="Search name, email, phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search staff" /></div>
          <Select value={f.roleId} onChange={(e) => setF({ roleId: e.target.value, page: '1' })} aria-label="Role"><option value="">All roles</option>{roles.data?.filter((r) => r.key !== 'parent').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
          <div className="grow" />
          {can('users.write') && <Button variant="primary" icon={<UserPlus />} onClick={() => setEditing({})}>Add staff</Button>}
        </div>
        {res.error && !res.data ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : !res.data ? <SkeletonList /> : items.length === 0 ? <Empty title="No staff found" /> : mobile ? (
          <div>{items.map((u) => (
            <button key={u.id} className="m-item" onClick={() => can('users.write') && setEditing(u)}>
              <Avatar name={u.name} />
              <div className="grow"><div className="t">{u.name}</div><div className="s">{u.roleName}{u.sections.length ? ` · ${u.sections.join(', ')}` : ''}</div></div>
              {u.status !== 'active' && <Badge>disabled</Badge>}
            </button>
          ))}</div>
        ) : (
          <DataTable
            id="staff" title="Staff" rows={items} rowKey={(u) => u.id}
            exportable={can('users.write') ? { fileName: 'staff', all: () => allPages((n, size) => api('/users', { query: { ...params, page: n, pageSize: size } })) } : undefined}
            columns={[
              { key: 'name', header: 'Name', required: true, value: (u) => u.name, cell: (u) => <div className="row"><Avatar size="sm" name={u.name} /><div><div className="bold">{u.name}</div><div className="tiny muted">{u.designation}</div></div></div> },
              { key: 'role', header: 'Role', value: (u) => u.roleName, cell: (u) => <Badge tone="brand">{u.roleName}</Badge> },
              { key: 'contact', header: 'Contact', value: (u) => [u.email, u.phone].filter(Boolean).join(' · '), cell: (u) => <><div className="small">{u.email}</div><div className="tiny muted">{u.phone}</div></> },
              { key: 'sections', header: 'Class teacher of', value: (u) => u.sections.join(', '), cell: (u) => <span className="small">{u.sections.length ? u.sections.join(', ') : <span className="muted">—</span>}</span> },
              { key: 'login', header: 'Last sign-in', value: (u) => (u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Never'), cell: (u) => <span className="small muted">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Never'}</span> },
              { key: 'status', header: 'Status', value: (u) => u.status, cell: (u) => <Badge tone={u.status === 'active' ? 'ok' : ''}>{u.status}</Badge> },
              ...(can('users.write') ? [{ key: 'actions', header: 'Actions', required: true, align: 'right' as const, cell: (u: any) => <div className="nowrap">
                    <Button size="sm" variant="ghost" icon={<Pencil />} onClick={() => setEditing(u)}>Edit</Button>
                    {u.id !== me?.user.id && <Button size="sm" variant="ghost" icon={<KeyRound />} onClick={() => reset(u)}>Reset</Button>}
                  
              </div> }] : []),
            ]}
          />
        )}
        <Pager page={page} pageSize={25} total={res.data?.total ?? 0} onPage={(p) => setF({ page: String(p) })} />
      </Card>
      {editing && <StaffForm user={editing} roles={roles.data ?? []} onClose={() => setEditing(null)} onTemp={(p) => setTemp(p)} onReset={() => reset(editing)} />}
      <Modal open={!!temp} onClose={() => setTemp(null)} title="Temporary password" footer={<Button variant="primary" onClick={() => setTemp(null)}>I have shared it</Button>}>
        <Alert tone="info">Share this with <b>{temp?.name}</b>. It is shown only once. They can change it from “My account”.</Alert>
        <div className="mono center mt-16" style={{ fontSize: 22, fontWeight: 700, letterSpacing: '.05em' }}>{temp?.password}</div>
      </Modal>
      {confirm.dialog}
    </>
  );
}

function StaffForm({ user, roles, onClose, onTemp, onReset }: { user: any; roles: any[]; onClose: () => void; onTemp: (p: { name: string; password: string }) => void; onReset: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const editing = !!user.id;
  const [f, setF] = useState({ name: user.name ?? '', email: user.email ?? '', phone: user.phone ?? '', designation: user.designation ?? '', roleId: user.roleId ?? roles.find((r) => r.key === 'teacher')?.id ?? '', status: user.status ?? 'active' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const body = { name: f.name, email: f.email, phone: f.phone || undefined, designation: f.designation || undefined, roleId: f.roleId, ...(editing ? { status: f.status } : {}) };
      const r = await api(editing ? `/users/${user.id}` : '/users', { method: editing ? 'PUT' : 'POST', body });
      toast.ok(editing ? 'Saved' : `${f.name} added`);
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: ['roles'] });
      onClose();
      if (r.tempPassword) onTemp({ name: f.name, password: r.tempPassword });
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={editing ? `Edit ${user.name}` : 'Add staff member'}
      footer={<>{editing && <Button variant="ghost" icon={<KeyRound />} onClick={() => { onClose(); onReset(); }} style={{ marginRight: 'auto' }}>Reset password</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="staff-form" loading={busy}>Save</Button></>}>
      <form id="staff-form" className="form-grid" onSubmit={submit}>
        {err && <div className="full"><Alert tone="bad">{err}</Alert></div>}
        <Field label="Full name" htmlFor="s-name"><Input id="s-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
        <Field label="Designation" htmlFor="s-des"><Input id="s-des" value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} placeholder="PGT Physics" /></Field>
        <Field label="Email (sign-in)" htmlFor="s-email"><Input id="s-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></Field>
        <Field label="Mobile" htmlFor="s-phone"><Input id="s-phone" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Role" htmlFor="s-role"><Select id="s-role" value={f.roleId} onChange={(e) => setF({ ...f, roleId: e.target.value })} required>{roles.filter((r) => r.key !== 'parent').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
        {editing && <Field label="Status" htmlFor="s-status"><Select id="s-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="active">Active</option><option value="disabled">Disabled (cannot sign in)</option></Select></Field>}
        {!editing && <div className="full small muted">A temporary password is generated and shown once after saving.</div>}
      </form>
    </Modal>
  );
}

function Roles() {
  const { can } = useAuth();
  const roles = useApi<any[]>(['roles'], '/roles');
  const catalogue = useApi<any[]>(['permissions'], '/roles/permissions', undefined, { staleTime: Infinity });
  const [editing, setEditing] = useState<any | null>(null);
  if (roles.error && !roles.data) return <ErrorState error={roles.error} onRetry={() => roles.refetch()} />;
  if (!roles.data) return <SkeletonList />;
  return (
    <>
      <div className="row between"><div className="small muted">System roles can be edited but not deleted. Parent access is fixed to own children.</div>{can('roles.write') && <Button variant="primary" icon={<Plus />} onClick={() => setEditing({ permissions: [] })}>New role</Button>}</div>
      <div className="grid grid-3">
        {roles.data.map((r) => (
          <div key={r.id} className="card card-pad col">
            <div className="row between"><h3 className="row"><ShieldCheck size={16} />{r.name}</h3>{r.isSystem ? <Badge>System</Badge> : <Badge tone="brand">Custom</Badge>}</div>
            <div className="small muted">{r.description}</div>
            <div className="small"><b>{r.members}</b> member{r.members === 1 ? '' : 's'} · <b>{r.permissions.length}</b> permissions</div>
            {can('roles.write') && r.key !== 'parent' && <Button size="sm" icon={<Pencil />} onClick={() => setEditing(r)} style={{ alignSelf: 'flex-start' }}>Edit permissions</Button>}
          </div>
        ))}
      </div>
      {editing && <RoleForm role={editing} catalogue={catalogue.data ?? []} onClose={() => setEditing(null)} />}
    </>
  );
}

function RoleForm({ role, catalogue, onClose }: { role: any; catalogue: { key: string; label: string; group: string }[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const editing = !!role.id;
  const [name, setName] = useState(role.name ?? '');
  const [description, setDescription] = useState(role.description ?? '');
  const [perms, setPerms] = useState<Set<string>>(new Set(role.permissions));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const groups = useMemo(() => {
    const m = new Map<string, typeof catalogue>();
    catalogue.forEach((p) => m.set(p.group, [...(m.get(p.group) ?? []), p]));
    return [...m.entries()];
  }, [catalogue]);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api(editing ? `/roles/${role.id}` : '/roles', { method: editing ? 'PUT' : 'POST', body: { name, description: description || undefined, permissions: [...perms] } });
      toast.ok('Role saved — members get the new access within a minute');
      void qc.invalidateQueries({ queryKey: ['roles'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await confirm.ask({ title: `Delete role “${role.name}”?`, body: 'Only roles with no members can be deleted.', confirm: 'Delete', danger: true }))) return;
    try { await api(`/roles/${role.id}`, { method: 'DELETE' }); toast.ok('Role deleted'); void qc.invalidateQueries({ queryKey: ['roles'] }); onClose(); } catch (e2) { setErr(errorMessage(e2)); }
  };
  return (
    <Modal open onClose={onClose} wide title={editing ? `Edit role: ${role.name}` : 'New role'}
      footer={<>{editing && !role.isSystem && <Button variant="ghost" icon={<Trash2 />} onClick={remove} style={{ marginRight: 'auto', color: 'var(--bad)' }}>Delete</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="role-form" loading={busy}>Save role</Button></>}>
      <form id="role-form" className="col gap-16" onSubmit={save}>
        {err && <Alert tone="bad">{err}</Alert>}
        <div className="form-grid">
          <Field label="Role name" htmlFor="r-name"><Input id="r-name" value={name} onChange={(e) => setName(e.target.value)} required /></Field>
          <Field label="Description" htmlFor="r-desc"><Textarea id="r-desc" rows={1} style={{ minHeight: 40 }} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        </div>
        {groups.map(([g, items]) => (
          <div key={g}>
            <div className="label" style={{ textTransform: 'capitalize', marginBottom: 6 }}>{g}</div>
            <div className="perm-grid">
              {items.map((p) => (
                <label key={p.key}><input type="checkbox" checked={perms.has(p.key)} onChange={(e) => setPerms((s) => { const n = new Set(s); if (e.target.checked) n.add(p.key); else n.delete(p.key); return n; })} />
                  <span><span className="small bold" style={{ display: 'block' }}>{p.label}</span><span className="tiny mono muted">{p.key}</span></span></label>
              ))}
            </div>
          </div>
        ))}
      </form>
      {confirm.dialog}
    </Modal>
  );
}

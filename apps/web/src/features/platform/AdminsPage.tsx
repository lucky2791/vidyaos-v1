import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, UserPlus } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { Alert, Avatar, Badge, Button, Card, ErrorState, SkeletonList, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { PasswordOnce } from './PasswordOnce';
import { PersonForm } from './SchoolDetail';

interface Admin { id: string; name: string; email: string; status: 'active' | 'disabled'; lastLoginAt: string | null; me: boolean }

export default function AdminsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const q = useApi<Admin[]>(['platform-admins'], '/platform/admins', undefined, { staleTime: 0 });
  const [adding, setAdding] = useState(false);
  const [password, setPassword] = useState<{ who: string; password: string } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['platform-admins'] });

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
                <div className="t">{a.name} {a.me && <Badge tone="brand">you</Badge>} {a.status === 'disabled' && <Badge>disabled</Badge>}</div>
                <div className="s">{a.email} · {a.lastLoginAt ? `signed in ${timeAgo(a.lastLoginAt)}` : 'never signed in'}</div>
              </div>
              {!a.me && (
                <div className="row">
                  <Button size="sm" icon={<KeyRound />} onClick={() => reset(a)}>Reset password</Button>
                  <Button size="sm" variant="ghost" onClick={() => setStatus(a)}>{a.status === 'active' ? 'Disable' : 'Enable'}</Button>
                </div>
              )}
            </div>
          ))}
        </Card>
      </div>
      {adding && <PersonForm title="Add platform admin" path="/platform/admins" onClose={() => setAdding(false)} onSaved={(who, pw) => { setAdding(false); refresh(); setPassword({ who, password: pw }); }} />}
      <PasswordOnce value={password} onClose={() => setPassword(null)} />
      {dialog}
    </Page>
  );
}

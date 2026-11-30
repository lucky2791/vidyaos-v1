import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useApi } from '@/lib/query';
import { Alert, Button, Card, Field, Input, SkeletonList, errorMessage, useConfirm, useToast } from '@/ui';

interface Address { subdomain: string | null; url: string | null; baseDomain: string | null; suggestion: string }

/** The school picks its own web address; parents and staff sign in there under the school's logo. */
export function WebAddress() {
  const qc = useQueryClient();
  const toast = useToast();
  const { reload } = useAuth();
  const { ask, dialog } = useConfirm();
  const q = useApi<Address>(['web-address'], '/school/web-address', undefined, { staleTime: 0 });
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (q.data) setName(q.data.subdomain ?? q.data.suggestion); }, [q.data]);
  if (!q.data) return <SkeletonList rows={2} />;
  const a = q.data;

  const save = async (value: string | null) => {
    setBusy(true); setErr(null);
    try {
      qc.setQueryData(['web-address'], await api<Address>('/school/web-address', { method: 'PUT', body: { subdomain: value } }));
      await reload();
      toast.ok(value ? 'Web address saved' : 'Web address removed');
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (a.subdomain && a.subdomain !== name && !(await ask({ title: 'Change the web address?', body: 'The old address stops working. Tell your staff and parents the new one.', confirm: 'Change' }))) return;
    await save(name);
  };
  const remove = async () => {
    if (await ask({ title: 'Remove the web address?', body: 'People then sign in at the main VidyaOS address.', confirm: 'Remove', danger: true })) await save(null);
  };

  return (
    <Card title="Your school’s web address">
      {dialog}
      <form className="col gap-12" onSubmit={submit} style={{ maxWidth: 560 }}>
        <div className="small muted">Choose a short name. Your staff and parents then sign in at that address, with your school’s logo and colour.</div>
        {!a.baseDomain && <Alert tone="info">You can reserve a name now. The address starts working once VidyaOS is set up on its own domain.</Alert>}
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Short name" htmlFor="subdomain" hint="3 to 30 letters, digits or hyphens.">
          <div className="row gap-4">
            <Input id="subdomain" required minLength={3} maxLength={30} autoComplete="off" value={name} onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} />
            {a.baseDomain && <span className="small muted" style={{ whiteSpace: 'nowrap' }}>.{a.baseDomain}</span>}
          </div>
        </Field>
        {a.url && (
          <div className="row-wrap gap-12">
            <a className="mono small" href={`${a.url}/login`} target="_blank" rel="noopener noreferrer">{a.url}</a>
            <Button size="sm" icon={<Copy />} onClick={() => navigator.clipboard.writeText(a.url!).then(() => toast.ok('Address copied'), () => toast.info(a.url!))}>Copy</Button>
            <a className="btn btn-sm" href={`${a.url}/login`} target="_blank" rel="noopener noreferrer"><ExternalLink />Open</a>
          </div>
        )}
        <div className="row-wrap">
          <Button type="submit" variant="primary" loading={busy} disabled={name === a.subdomain}>{a.subdomain ? 'Change address' : 'Create address'}</Button>
          {a.subdomain && <Button variant="ghost" onClick={remove}>Remove</Button>}
        </div>
      </form>
    </Card>
  );
}

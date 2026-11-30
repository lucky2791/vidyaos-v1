import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { Alert, Badge, Button, Card, ErrorState, Field, Input, Select, SkeletonList, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

interface FieldView { key: string; group: string; label: string; type: 'text' | 'secret' | 'select' | 'number'; options?: { value: string; label: string }[]; help?: string; showWhen?: { key: string; in: string[] }; source: 'saved' | 'server' | 'none'; value: string; hint: string | null }

const GROUPS = [
  { id: 'sms', title: 'SMS (login OTP and parent alerts)', about: 'Choose a provider. Until then messages are only written to the server log. Each parent message needs its own DLT template; a school switches the ones it wants under Settings.', test: true },
  { id: 'mail', title: 'Email', about: 'Password reset codes and welcome emails. Until a provider is chosen they are only written to the server log.', test: true },
  { id: 'payments', title: 'Plan payments', about: 'Which gateway takes website registrations and renewals.', test: false },
  { id: 'razorpay', title: 'Razorpay (plan payments)', about: 'Your own account. Point its webhook to /api/payments/webhook/razorpay on your domain.', test: true },
  { id: 'cashfree', title: 'Cashfree (plan payments)', about: 'Your own account. Stay on Test until you are live. Webhook: /api/payments/webhook/cashfree on your domain.', test: true },
  { id: 'push', title: 'Push notifications', about: 'New keys mean every device has to turn notifications on again.', test: false },
  { id: 'storage', title: 'Picture storage (school logos)', about: 'Changing the choice applies to new uploads; pictures already saved stay where they are.', test: true },
  { id: 'ai', title: 'AI (circular drafts and Ask Vidya)', about: 'Sent to the chosen provider: what staff type, the school name for drafts, and class-wise totals (no names) for Ask Vidya. Usage is billed to this key.', test: true },
];

/** Platform admin only: API keys of outside services. */
export default function IntegrationsPage() {
  const q = useApi<FieldView[]>(['integrations'], '/platform/integrations', undefined, { staleTime: 0, gcTime: 0 });
  return (
    <Page title="Integrations" sub="API keys for the whole platform. Saved keys are encrypted and work at once.">
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : (
        <div className="col gap-12" style={{ maxWidth: 720 }}>
          {GROUPS.map((g) => <GroupCard key={g.id} group={g} fields={q.data!.filter((f) => f.group === g.id)} />)}
        </div>
      )}
    </Page>
  );
}

function GroupCard({ group, fields }: { group: (typeof GROUPS)[number]; fields: FieldView[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  /** A provider's own fields show only while that provider is chosen. */
  const current = (key: string) => {
    const f = fields.find((x) => x.key === key);
    return edits[key] ?? (f?.value || f?.options?.[0]?.value || '');
  };
  const visible = fields.filter((f) => !f.showWhen || f.showWhen.in.includes(current(f.showWhen.key)));
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const changed = Object.keys(edits).length > 0;

  const run = async (name: string, action: () => Promise<{ message: string } | unknown>, done?: string) => {
    setBusy(name); setErr(null);
    try {
      const r = await action();
      toast.ok(done ?? (r as { message: string }).message);
    } catch (e) { setErr(errorMessage(e)); }
    setBusy('');
  };
  const reload = () => qc.invalidateQueries({ queryKey: ['integrations'] });
  const put = (values: Record<string, string | null>) => api('/platform/integrations', { method: 'PUT', body: { values } });

  const save = (e: FormEvent) => {
    e.preventDefault();
    void run('save', async () => { await put(edits); await reload(); setEdits({}); }, 'Saved');
  };
  const remove = async () => {
    if (!(await ask({ title: `Remove saved ${group.title} keys?`, body: 'The server environment values, if any, will be used again.', confirm: 'Remove', danger: true }))) return;
    await run('remove', async () => { await put(Object.fromEntries(fields.filter((f) => f.source === 'saved').map((f) => [f.key, null]))); await reload(); setEdits({}); }, 'Removed');
  };
  const generate = async () => {
    if (!(await ask({ title: 'Create new push keys?', body: 'Every device will have to turn notifications on again.', confirm: 'Create keys' }))) return;
    await run('generate', async () => { await api('/platform/integrations/push/generate', { method: 'POST' }); await reload(); setEdits({}); }, 'New push keys saved');
  };

  const saved = fields.some((f) => f.source === 'saved');
  const server = fields.some((f) => f.source === 'server');
  return (
    <Card title={group.title} actions={<Badge tone={saved ? 'ok' : server ? 'info' : 'warn'}>{saved ? 'saved here' : server ? 'server default' : 'not set'}</Badge>}>
      <form className="col gap-12" onSubmit={save} autoComplete="off">
        <div className="small muted">{group.about}</div>
        {err && <Alert tone="bad">{err}</Alert>}
        {visible.map((f) => {
          const id = `i-${f.key}`;
          const value = edits[f.key] ?? f.value;
          const set = (v: string) => setEdits((x) => ({ ...x, [f.key]: v }));
          return (
            <Field key={f.key} label={f.label} htmlFor={id} hint={f.help}>
              {f.type === 'select' ? (
                <Select id={id} value={value || f.options![0].value} onChange={(e) => set(e.target.value)}>
                  {f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              ) : (
                <Input id={id} type={f.type === 'secret' ? 'password' : f.type === 'number' ? 'number' : 'text'} autoComplete="new-password" spellCheck={false}
                  value={edits[f.key] ?? (f.type === 'secret' ? '' : f.value)} placeholder={f.type === 'secret' && f.hint ? `${f.hint} · leave blank to keep` : ''}
                  onChange={(e) => {
                    // An emptied secret box means "keep the saved one"; use Remove to delete it.
                    if (f.type === 'secret' && !e.target.value) setEdits(({ [f.key]: _drop, ...rest }) => rest);
                    else set(e.target.value);
                  }} />
              )}
            </Field>
          );
        })}
        {group.id === 'sms' && <Field label="Mobile number for a test message" htmlFor="i-phone"><Input id="i-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ''))} /></Field>}
        {group.id === 'mail' && <Field label="Email address for a test message" htmlFor="i-email"><Input id="i-email" type="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} /></Field>}
        <div className="row-wrap">
          <Button type="submit" variant="primary" disabled={!changed} loading={busy === 'save'}>Save</Button>
          {group.test && <Button disabled={changed} loading={busy === 'test'} onClick={() => run('test', () => api('/platform/integrations/test', { body: { target: group.id, ...(phone ? { phone } : {}), ...(email ? { email } : {}) } }))}>Test</Button>}
          {group.id === 'push' && <Button loading={busy === 'generate'} onClick={generate}>Create new keys</Button>}
          {saved && <Button variant="ghost" loading={busy === 'remove'} onClick={remove}>Remove saved</Button>}
        </div>
        {changed && group.test && <div className="tiny muted">Save before testing.</div>}
      </form>
      {dialog}
    </Card>
  );
}

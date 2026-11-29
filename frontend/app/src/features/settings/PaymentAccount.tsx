import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/lib/query';
import { Alert, Badge, Button, Card, ErrorState, Field, Input, SkeletonList, errorMessage, useConfirm, useToast } from '@/ui';

interface Account { configured: boolean; keyId: string | null; hasWebhookSecret: boolean; webhookUrl: string }

/** The school's own Razorpay account, so parents' fees go straight to the school. */
export function PaymentAccount() {
  const qc = useQueryClient();
  const toast = useToast();
  const { reload } = useAuth();
  const { ask, dialog } = useConfirm();
  const q = useApi<Account>(['payment-account'], '/school/payment-account', undefined, { staleTime: 0 });
  const [f, setF] = useState({ keyId: '', keySecret: '', webhookSecret: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (q.data?.keyId) setF((x) => ({ ...x, keyId: q.data!.keyId! })); }, [q.data]);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  const a = q.data;

  const after = async (data: Account, message: string) => {
    qc.setQueryData(['payment-account'], data);
    await qc.invalidateQueries({ queryKey: ['settings'] });
    await reload();
    toast.ok(message);
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const data = await api<Account>('/school/payment-account', { method: 'PUT', body: f });
      setF((x) => ({ ...x, keySecret: '', webhookSecret: '' }));
      await after(data, 'Payment account saved');
    } catch (x) { setErr(x instanceof ApiError && Object.values(x.fields)[0] ? Object.values(x.fields)[0]! : errorMessage(x)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await ask({ title: 'Remove the payment account?', body: 'Parents can no longer pay online until keys are added again.', confirm: 'Remove', danger: true }))) return;
    try { await after(await api<Account>('/school/payment-account', { method: 'DELETE' }), 'Payment account removed'); setF({ keyId: '', keySecret: '', webhookSecret: '' }); } catch (x) { toast.error(x); }
  };

  return (
    <Card title="Online fee payments (Razorpay)" actions={a.configured ? <Badge tone="ok">Connected</Badge> : <Badge>Not connected</Badge>}>
      {dialog}
      <form className="col gap-12" onSubmit={save} style={{ maxWidth: 560 }}>
        <div className="small muted">Use your school’s own Razorpay account: fees paid by parents are settled by Razorpay to your bank, not to Ethersoftex. Find the keys in the Razorpay dashboard under Account &amp; Settings → API keys. No account yet? Create one at razorpay.com with the school’s PAN and bank details. To take fees only at the counter, switch off “Online payments” under Preferences.</div>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Key ID" htmlFor="rzp-id"><Input id="rzp-id" required autoComplete="off" placeholder="rzp_live_…" value={f.keyId} onChange={(e) => setF({ ...f, keyId: e.target.value.trim() })} /></Field>
        <Field label="Key secret" htmlFor="rzp-secret" hint={a.configured ? 'Saved. Leave empty to keep it.' : undefined}><Input id="rzp-secret" type="password" autoComplete="new-password" value={f.keySecret} onChange={(e) => setF({ ...f, keySecret: e.target.value })} /></Field>
        <Field label="Webhook secret" htmlFor="rzp-hook" hint={a.hasWebhookSecret ? 'Saved. Leave empty to keep it.' : 'Choose any long secret and enter the same one in Razorpay.'}><Input id="rzp-hook" type="password" autoComplete="new-password" value={f.webhookSecret} onChange={(e) => setF({ ...f, webhookSecret: e.target.value })} /></Field>
        <Alert tone="info" title="Webhook address">In Razorpay, add a webhook for the event <b>payment.captured</b> with this address: <span className="mono" style={{ overflowWrap: 'anywhere' }}>{a.webhookUrl}</span></Alert>
        <div className="row-wrap">
          <Button type="submit" variant="primary" loading={busy}>Save</Button>
          {a.configured && <Button variant="danger" onClick={remove}>Remove</Button>}
        </div>
      </form>
    </Card>
  );
}

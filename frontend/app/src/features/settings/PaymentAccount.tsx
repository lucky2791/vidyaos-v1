import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/lib/query';
import { Alert, Badge, Button, Card, ErrorState, Field, Input, Segmented, Select, SkeletonList, errorMessage, useConfirm, useToast } from '@/ui';

type Provider = 'razorpay' | 'cashfree';
interface Account { configured: boolean; provider: Provider; mode: 'sandbox' | 'production'; keyId: string | null; hasWebhookSecret: boolean; webhookUrls: Record<Provider, string> }

const NAMES = { razorpay: 'Razorpay', cashfree: 'Cashfree' };

/** The school's own gateway account, so parents' fees go straight to the school. */
export function PaymentAccount() {
  const qc = useQueryClient();
  const toast = useToast();
  const { reload } = useAuth();
  const { ask, dialog } = useConfirm();
  const q = useApi<Account>(['payment-account'], '/school/payment-account', undefined, { staleTime: 0 });
  const [provider, setProvider] = useState<Provider>('razorpay');
  const [mode, setMode] = useState<'sandbox' | 'production'>('sandbox');
  const [f, setF] = useState({ keyId: '', keySecret: '', webhookSecret: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!q.data?.configured) return;
    setProvider(q.data.provider);
    setMode(q.data.mode);
    setF((x) => ({ ...x, keyId: q.data!.keyId! }));
  }, [q.data]);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  const a = q.data;
  const saved = a.configured && a.provider === provider;

  const after = async (data: Account, message: string) => {
    qc.setQueryData(['payment-account'], data);
    await qc.invalidateQueries({ queryKey: ['settings'] });
    await reload();
    toast.ok(message);
  };
  const pick = (p: Provider) => {
    setProvider(p);
    setErr(null);
    setF({ keyId: a.configured && a.provider === p ? a.keyId! : '', keySecret: '', webhookSecret: '' });
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const data = await api<Account>('/school/payment-account', { method: 'PUT', body: { provider, mode, ...f } });
      setF((x) => ({ ...x, keySecret: '', webhookSecret: '' }));
      await after(data, 'Payment account saved');
    } catch (x) { setErr(x instanceof ApiError && Object.values(x.fields)[0] ? Object.values(x.fields)[0]! : errorMessage(x)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await ask({ title: 'Remove the payment account?', body: 'Parents can no longer pay online until keys are added again.', confirm: 'Remove', danger: true }))) return;
    try { await after(await api<Account>('/school/payment-account', { method: 'DELETE' }), 'Payment account removed'); setF({ keyId: '', keySecret: '', webhookSecret: '' }); } catch (x) { toast.error(x); }
  };

  return (
    <Card title="Online fee payments" actions={a.configured ? <Badge tone="ok">Connected</Badge> : <Badge>Not connected</Badge>}>
      {dialog}
      <form className="col gap-12" onSubmit={save} style={{ maxWidth: 560 }}>
        <div className="small muted">Use your school’s own gateway account: fees paid by parents are settled to your bank, not to Ethersoftex. No account yet? Create one with the school’s PAN and bank details. To take fees only at the counter, switch off “Online payments” under Preferences.</div>
        <Segmented ariaLabel="Payment gateway account" value={provider} onChange={pick} items={[{ value: 'razorpay', label: 'Razorpay' }, { value: 'cashfree', label: 'Cashfree' }]} />
        {err && <Alert tone="bad">{err}</Alert>}
        {provider === 'cashfree' && (
          <Field label="Mode" htmlFor="pg-mode" hint="Stay on Test while trying it out. Choose Live with your live keys.">
            <Select id="pg-mode" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}><option value="sandbox">Test (sandbox)</option><option value="production">Live</option></Select>
          </Field>
        )}
        <Field label={provider === 'cashfree' ? 'App ID' : 'Key ID'} htmlFor="pg-id" hint={provider === 'razorpay' ? 'A test key (rzp_test_…) takes no real money.' : undefined}>
          <Input id="pg-id" required autoComplete="off" placeholder={provider === 'razorpay' ? 'rzp_live_…' : ''} value={f.keyId} onChange={(e) => setF({ ...f, keyId: e.target.value.trim() })} />
        </Field>
        <Field label={provider === 'cashfree' ? 'Secret key' : 'Key secret'} htmlFor="pg-secret" hint={saved ? 'Saved. Leave empty to keep it.' : undefined}>
          <Input id="pg-secret" type="password" autoComplete="new-password" value={f.keySecret} onChange={(e) => setF({ ...f, keySecret: e.target.value })} />
        </Field>
        {provider === 'razorpay' && (
          <Field label="Webhook secret" htmlFor="pg-hook" hint={saved && a.hasWebhookSecret ? 'Saved. Leave empty to keep it.' : 'Choose any long secret and enter the same one in Razorpay.'}>
            <Input id="pg-hook" type="password" autoComplete="new-password" value={f.webhookSecret} onChange={(e) => setF({ ...f, webhookSecret: e.target.value })} />
          </Field>
        )}
        <Alert tone="info" title="Webhook address">
          In {NAMES[provider]}, add a webhook for {provider === 'razorpay' ? <>the event <b>payment.captured</b></> : <>successful payments</>} with this address: <span className="mono" style={{ overflowWrap: 'anywhere' }}>{a.webhookUrls[provider]}</span>
        </Alert>
        <div className="row-wrap">
          <Button type="submit" variant="primary" loading={busy}>Save</Button>
          {a.configured && <Button variant="danger" onClick={remove}>Remove</Button>}
        </div>
      </form>
    </Card>
  );
}

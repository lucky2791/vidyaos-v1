import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { api, openPdf } from '@/lib/api';
import { useApi } from '@/lib/query';
import { fmtDate, inr } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Segmented, SkeletonList, Stat, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

interface Price { basePaise: number; gstPaise: number; amountPaise: number }
interface Data {
  plan: { key: string; name: string; studentLimit: number | null }; students: number; gstPercent: number;
  state: 'active' | 'expiring' | 'past_due' | 'read_only'; paidUntil: string | null; readOnlyFrom: string | null;
  choices: { key: string; name: string; studentLimit: number | null; fits: boolean; yearly: Price; monthly: Price }[];
  payments: { id: string; planKey: string; cycle: string; students: number; amountPaise: number; periodFrom: string; periodTo: string; paidAt: string; gateway: string; gatewayPaymentId: string }[];
  canPayOnline: boolean; testPayments: boolean;
  invoices: { id: string; number: string; issuedOn: string; totalPaise: number }[];
}
interface Order { gateway: 'mock' | 'razorpay'; keyId: string; gatewayOrderId: string; amountPaise: number; planName: string }

const STATE = { active: ['Active', 'ok'], expiring: ['Ending soon', 'warn'], past_due: ['Payment due', 'warn'], read_only: ['Read-only', 'bad'] } as const;

function loadRazorpay() {
  return new Promise<void>((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not open the payment window. Check your internet connection.'));
    document.body.appendChild(s);
  });
}

/** The school's VidyaOS plan: where it stands, renewing it, and what was paid. */
export default function SubscriptionPage() {
  const { reload } = useAuth();
  const toast = useToast();
  const q = useApi<Data>(['subscription'], '/subscription', undefined, { staleTime: 0 });
  const [cycle, setCycle] = useState<'yearly' | 'monthly'>('yearly');
  const [order, setOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const d = q.data;

  const done = async () => { setOrder(null); await Promise.all([q.refetch(), reload()]); toast.ok('Payment received. Thank you.'); };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  const start = (plan: string) => run(async () => {
    const o = await api<Order>('/subscription/order', { body: { plan, cycle } });
    setOrder(o);
    if (o.gateway !== 'razorpay') return;
    await loadRazorpay();
    new window.Razorpay({
      key: o.keyId, order_id: o.gatewayOrderId, amount: o.amountPaise, currency: 'INR', name: 'VidyaOS', description: `${o.planName} plan`,
      handler: (r: any) => { void run(async () => { await api('/subscription/verify', { body: { gatewayOrderId: o.gatewayOrderId, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature } }); await done(); }); },
    }).open();
  });
  const testPay = () => run(async () => { await api('/subscription/test-pay', { body: { gatewayOrderId: order!.gatewayOrderId } }); await done(); });

  return (
    <Page title="Plan & billing" sub="Your school’s VidyaOS plan">
      {q.error && !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d ? <SkeletonList /> : (
        <div className="col gap-12" style={{ maxWidth: 860 }}>
          {d.state === 'read_only' && <Alert tone="bad">The plan has ended and VidyaOS is read-only: you can see and export everything, but not change it. Pay below to continue.</Alert>}
          {d.state === 'past_due' && <Alert tone="warn">The paid period has ended. VidyaOS becomes read-only on {fmtDate(d.readOnlyFrom!)}.</Alert>}
          {err && <Alert tone="bad">{err}</Alert>}
          <div className="grid grid-3">
            <Stat label="Plan" value={d.plan.name} sub={d.plan.studentLimit ? `Up to ${d.plan.studentLimit} students` : 'No student limit'} />
            <Stat label="Active students" value={d.students.toLocaleString('en-IN')} />
            <Stat label="Paid until" value={d.paidUntil ? fmtDate(d.paidUntil) : 'No end date'} sub={STATE[d.state][0]} />
          </div>

          {order?.gateway === 'mock' && (
            <Alert tone="info" title="Test payment">No money is taken on this server. <b>{inr(order.amountPaise)}</b> for {order.planName}.
              <div className="mt-8"><Button variant="primary" loading={busy} onClick={testPay}>Complete test payment</Button></div>
            </Alert>
          )}

          <Card title="Renew or change plan" actions={<Segmented ariaLabel="Billing period" value={cycle} onChange={setCycle} items={[{ value: 'yearly', label: 'Yearly' }, { value: 'monthly', label: 'Monthly' }]} />}>
            {d.choices.length === 0 ? <div className="small muted">No plan can be bought online yet. Please contact us.</div> : (
              <div className="col gap-12">
                {d.choices.map((c) => {
                  const price = c[cycle];
                  return (
                    <div key={c.key} className="row-wrap gap-12">
                      <div className="grow" style={{ minWidth: 200 }}>
                        <div className="bold">{c.name}{c.key === d.plan.key && <> <Badge tone="brand">current</Badge></>}</div>
                        <div className="small muted">{inr(price.basePaise)} + GST {inr(price.gstPaise)}{c.fits ? '' : ` · only up to ${c.studentLimit} students`}</div>
                      </div>
                      <div className="bold num">{inr(price.amountPaise)}</div>
                      <Button size="sm" variant="primary" disabled={!c.fits || !d.canPayOnline || busy} onClick={() => start(c.key)}>Pay</Button>
                    </div>
                  );
                })}
                <div className="tiny muted">Prices are for {d.students} active students. Time already paid for is kept: the new period starts after it. Plans do not renew by themselves.</div>
                {!d.canPayOnline && <div className="small muted">Online payment is not available yet. Please contact us to renew.</div>}
              </div>
            )}
          </Card>

          <Card title="Payments" pad={false}>
            {d.payments.length === 0 ? <Empty title="No payments yet" /> : d.payments.map((p) => (
              <div key={p.id} className="m-item" style={{ cursor: 'default' }}>
                <div className="grow"><div className="t">{p.planKey} · {p.cycle} · {p.students} students</div><div className="s">{fmtDate(p.periodFrom)} to {fmtDate(p.periodTo)} · {p.gatewayPaymentId}{p.gateway === 'mock' ? ' · test payment' : ''}</div></div>
                <div className="right"><div className="bold num">{inr(p.amountPaise)}</div><div className="tiny muted">{fmtDate(p.paidAt)}</div></div>
              </div>
            ))}
          </Card>
          {d.invoices.length > 0 ? (
            <Card title="Tax invoices" pad={false}>
              {d.invoices.map((i) => (
                <div key={i.id} className="m-item" style={{ cursor: 'default' }}>
                  <div className="grow"><div className="t">{i.number}</div><div className="s">{fmtDate(i.issuedOn)} · {inr(i.totalPaise)}</div></div>
                  <Button size="sm" onClick={() => openPdf(`/subscription/invoices/${i.id}.pdf`).catch(toast.error)}>Open</Button>
                </div>
              ))}
            </Card>
          ) : <div className="tiny muted">The payment list is not a tax invoice. Ask Ethersoftex for one.</div>}
        </div>
      )}
    </Page>
  );
}

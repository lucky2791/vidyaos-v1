import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, CreditCard } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { inr } from '@/lib/format';
import { Alert, Badge, Button, ErrorState, Field, Input, Segmented, Select, SkeletonList, errorMessage } from '@/ui';
import { AuthLayout } from './AuthLayout';
import { PasswordInput } from './PasswordInput';

interface Plan { key: string; name: string; tagline: string; features: string[]; pricePaise: number; minYearlyPaise: number; studentLimit: number | null; trialDays: number; selfServe: boolean; popular: boolean }
interface Plans { plans: Plan[]; gstPercent: number; onlinePurchase: boolean; testPayments: boolean }
interface Started {
  status: 'payment_required' | 'ready'; orderId: string; gateway?: 'razorpay' | 'mock'; keyId?: string; gatewayOrderId?: string;
  basePaise?: number; gstPaise?: number; amountPaise?: number; planName?: string; schoolName?: string; schoolCode?: string; adminEmail?: string;
}
interface Done { schoolName: string; schoolCode: string; adminEmail: string }

const FEE_CHOICES = [
  { value: 'razorpay', label: 'Online, into our Razorpay account', hint: 'Money goes straight to the school’s bank. You add the keys after signing in. Counter payments work too.' },
  { value: 'counter', label: 'Only at the fee counter', hint: 'Your staff record cash, cheque, UPI or bank transfer. Online payment can be switched on later.' },
  { value: 'later', label: 'Decide later', hint: 'Choose any time under Settings.' },
];
const BOARDS = ['CBSE', 'ICSE', 'UP Board', 'Maharashtra Board', 'RBSE', 'MP Board', 'Bihar Board', 'State Board', 'Other'];
const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'];
const STEPS = ['Plan', 'School', 'Your account', 'Review'];

/** Same sum as the server, for display. The amount charged is always the server's. */
function estimate(p: Plan, students: number, cycle: 'monthly' | 'yearly', gst: number) {
  const yearly = p.pricePaise ? Math.max(p.pricePaise * students, p.minYearlyPaise) : 0;
  const base = cycle === 'yearly' ? yearly : Math.ceil(yearly / 10);
  const tax = Math.round((base * gst) / 100);
  return { base, tax, total: base + tax };
}

/** A plan can be started here if it is paid and payments are on, or if free starts are allowed. */
const canStart = (p: Plan, online: boolean) => (p.pricePaise > 0 ? online : p.selfServe && p.trialDays > 0);

function loadRazorpay() {
  return new Promise<void>((resolve, reject) => {
    if ((window as any).Razorpay) return resolve();
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not open the payment window. Check your internet connection.'));
    document.body.appendChild(s);
  });
}

export default function RegisterPage() {
  const [sp] = useSearchParams();
  const q = useApi<Plans>(['public-plans'], '/public/plans', undefined, { staleTime: 0, gcTime: 0 });
  const [step, setStep] = useState(0);
  const [planKey, setPlanKey] = useState(sp.get('plan') ?? '');
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>(sp.get('cycle') === 'monthly' ? 'monthly' : 'yearly');
  const [students, setStudents] = useState('200');
  const [school, setSchool] = useState({ name: sp.get('school')?.slice(0, 120) ?? '', board: 'CBSE', city: '', state: 'Uttar Pradesh', address: '', phone: '', feeCollection: 'later' });
  const [admin, setAdmin] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [accept, setAccept] = useState(false);
  const [website, setWebsite] = useState('');
  const [order, setOrder] = useState<Started | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const plans = useMemo(() => q.data?.plans ?? [], [q.data]);
  const online = !!q.data?.onlinePurchase;
  const plan = plans.find((p) => p.key === planKey);
  useEffect(() => {
    if (!plan && plans.length) setPlanKey((plans.find((p) => p.popular && canStart(p, online)) ?? plans.find((p) => canStart(p, online)) ?? plans[0]!).key);
  }, [plans, plan, online]);

  const count = Math.max(0, Math.floor(Number(students) || 0));
  const price = useMemo(() => (plan && q.data ? estimate(plan, count, cycle, q.data.gstPercent) : null), [plan, count, cycle, q.data]);
  const overLimit = !!plan?.studentLimit && count > plan.studentLimit;
  const utm = Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign'].flatMap((k) => (sp.get(k) ? [[k, sp.get(k)!.slice(0, 200)]] : [])));

  const go = (n: number) => { setError(null); setOrder(null); setStep(n); window.scrollTo(0, 0); };
  const next = (e: FormEvent) => {
    e.preventDefault();
    if (step === 0 && (!plan || !canStart(plan, online) || count < 1 || overLimit)) return setError(overLimit ? `This plan is for up to ${plan!.studentLimit} students.` : 'Choose a plan that can be started online, and enter your student count.');
    if (step === 2 && admin.password !== admin.confirm) return setError('The two passwords do not match.');
    go(step + 1);
  };

  const finish = async (path: string, body?: unknown) => {
    const r = await api<Done>(path, { method: 'POST', body });
    setDone(r);
  };

  const openRazorpay = async (o: Started) => {
    await loadRazorpay();
    new (window as any).Razorpay({
      key: o.keyId, order_id: o.gatewayOrderId, amount: o.amountPaise, currency: 'INR', name: 'VidyaOS', description: `${o.planName} plan`,
      prefill: { name: admin.name, email: admin.email, contact: admin.phone },
      handler: (r: any) => {
        setBusy(true);
        finish(`/public/signup/${o.orderId}/pay`, { paymentId: r.razorpay_payment_id, signature: r.razorpay_signature })
          .catch((e) => setError(`${errorMessage(e)} If money was taken, your school is created automatically within a few minutes; do not pay again.`))
          .finally(() => setBusy(false));
      },
    }).open();
  };

  const pay = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      // An order already made is paid again, not duplicated.
      const o = order ?? await api<Started>('/public/signup', {
        body: { plan: plan!.key, cycle, students: count, school, admin: { name: admin.name, email: admin.email, phone: admin.phone, password: admin.password }, acceptTerms: accept, website, utm },
      });
      if (o.status === 'ready') setDone(o as Done);
      else {
        setOrder(o);
        if (o.gateway === 'razorpay') await openRazorpay(o);
      }
    } catch (e2) { setError(errorMessage(e2)); }
    setBusy(false);
  };

  const testPay = async () => {
    setBusy(true); setError(null);
    try { await finish(`/public/signup/${order!.orderId}/test-pay`); } catch (e) { setError(errorMessage(e)); }
    setBusy(false);
  };

  if (done) {
    return (
      <AuthLayout headline="Your school is ready." wide>
        <div className="col gap-16" role="status">
          <CheckCircle2 size={48} color="var(--ok)" />
          <h1>{done.schoolName} is set up</h1>
          <div className="reg-summary">
            <div><span>School code</span><b className="mono">{done.schoolCode}</b></div>
            <div><span>Sign in with</span><b>{done.adminEmail}</b></div>
          </div>
          <p className="muted">Use the password you just chose. Next: add your classes, then import students from Excel/CSV.</p>
          <a className="btn btn-primary btn-lg btn-block" href="/login">Sign in to your school</a>
        </div>
      </AuthLayout>
    );
  }

  const text = (id: string, label: string, value: string, onChange: (v: string) => void, extra: Record<string, unknown> = {}, hint?: string) => (
    <Field label={label} htmlFor={id} hint={hint}><Input id={id} value={value} onChange={(e) => onChange(e.target.value)} {...extra} /></Field>
  );

  return (
    <AuthLayout headline="Set up your school in a few minutes." wide>
      <h1>Create your school</h1>
      <p className="muted mt-4">Already using VidyaOS? <Link to="/login">Sign in</Link></p>

      <ol className="steps" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? 'now' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>
            <span>{i < step ? <Check size={14} /> : i + 1}</span>{s}
          </li>
        ))}
      </ol>

      {error && <div className="mt-12"><Alert tone="bad">{error}</Alert></div>}
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={3} /> : (
        <form className="col gap-16 mt-16" onSubmit={step === 3 ? pay : next}>
          {step === 0 && (
            <>
              {!plans.some((p) => canStart(p, online)) && (
                <Alert tone="warn">Online registration is not open yet. Call or WhatsApp <a href="tel:+919170704141">+91 91707 04141</a> for a free demo.</Alert>
              )}
              <Segmented ariaLabel="Billing" value={cycle} onChange={setCycle} items={[{ value: 'yearly', label: 'Yearly · 2 months free' }, { value: 'monthly', label: 'Monthly' }]} />
              <div className="plan-pick" role="radiogroup" aria-label="Plan">
                {plans.map((p) => (
                  <label key={p.key} className={`plan-card ${planKey === p.key ? 'on' : ''} ${canStart(p, online) ? '' : 'off'}`}>
                    <input type="radio" name="plan" checked={planKey === p.key} disabled={!canStart(p, online)} onChange={() => setPlanKey(p.key)} />
                    <span className="row between"><b>{p.name}</b>{p.popular && <Badge tone="brand">Most popular</Badge>}</span>
                    <span className="price">{p.pricePaise ? <>{inr(p.pricePaise)}<small> / student / year</small></> : p.trialDays ? <>Free<small> for {p.trialDays} days</small></> : <small>Contact us</small>}</span>
                    <span className="small muted">{p.tagline}</span>
                    {planKey === p.key && <ul>{p.features.map((f) => <li key={f}><Check size={13} />{f}</li>)}</ul>}
                  </label>
                ))}
              </div>
              {text('reg-students', 'Number of students', students, setStudents, { type: 'number', min: 1, max: 20000, required: true, inputMode: 'numeric' }, plan?.studentLimit ? `Up to ${plan.studentLimit} on this plan.` : undefined)}
              {price && price.total > 0 && (
                <div className="reg-summary">
                  <div><span>{cycle === 'yearly' ? 'Per year' : 'Per month'}</span><b>{inr(price.base)}</b></div>
                  <div><span>GST {q.data.gstPercent}%</span><b>{inr(price.tax)}</b></div>
                  <div className="total"><span>You pay</span><b>{inr(price.total)}</b></div>
                </div>
              )}
            </>
          )}

          {step === 1 && (
            <div className="form-grid">
              <div className="full">{text('reg-school', 'School name', school.name, (v) => setSchool({ ...school, name: v }), { required: true, minLength: 3, autoComplete: 'organization' })}</div>
              <Field label="Board" htmlFor="reg-board"><Select id="reg-board" value={school.board} onChange={(e) => setSchool({ ...school, board: e.target.value })}>{BOARDS.map((b) => <option key={b}>{b}</option>)}</Select></Field>
              <Field label="State or UT" htmlFor="reg-state"><Select id="reg-state" value={school.state} onChange={(e) => setSchool({ ...school, state: e.target.value })}>{STATES.map((b) => <option key={b}>{b}</option>)}</Select></Field>
              {text('reg-city', 'City', school.city, (v) => setSchool({ ...school, city: v }), { required: true, minLength: 2, autoComplete: 'address-level2' })}
              {text('reg-phone', 'School phone (optional)', school.phone, (v) => setSchool({ ...school, phone: v }), { inputMode: 'tel' })}
              <div className="full">{text('reg-address', 'Address (optional)', school.address, (v) => setSchool({ ...school, address: v }), { autoComplete: 'street-address' })}</div>
              <div className="full">
                <div className="bold small" id="reg-fees">How will parents pay fees?</div>
                <div className="plan-pick mt-8" role="radiogroup" aria-labelledby="reg-fees">
                  {FEE_CHOICES.map((c) => (
                    <label key={c.value} className={`plan-card ${school.feeCollection === c.value ? 'on' : ''}`}>
                      <input type="radio" name="fee-collection" checked={school.feeCollection === c.value} onChange={() => setSchool({ ...school, feeCollection: c.value })} />
                      <b>{c.label}</b>
                      <span className="small muted">{c.hint}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="form-grid">
              <div className="full">{text('reg-name', 'Your name', admin.name, (v) => setAdmin({ ...admin, name: v }), { required: true, minLength: 2, autoComplete: 'name' }, 'You become the school administrator.')}</div>
              {text('reg-email', 'Email', admin.email, (v) => setAdmin({ ...admin, email: v }), { type: 'email', required: true, autoComplete: 'email' })}
              {text('reg-mobile', 'Mobile number', admin.phone, (v) => setAdmin({ ...admin, phone: v }), { required: true, inputMode: 'tel', autoComplete: 'tel', pattern: '(\\+?91[ -]?)?[6-9][0-9]{9}' }, '10-digit Indian mobile.')}
              <Field label="Password" htmlFor="reg-pw" hint="At least 10 characters."><PasswordInput id="reg-pw" value={admin.password} onChange={(e) => setAdmin({ ...admin, password: e.target.value })} required minLength={10} autoComplete="new-password" /></Field>
              <Field label="Repeat password" htmlFor="reg-pw2"><PasswordInput id="reg-pw2" value={admin.confirm} onChange={(e) => setAdmin({ ...admin, confirm: e.target.value })} required minLength={10} autoComplete="new-password" /></Field>
              {/* Left empty by people; bots fill it. */}
              <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: 'absolute', left: -9999, width: 1, height: 1 }} />
            </div>
          )}

          {step === 3 && plan && price && (
            <>
              <div className="reg-summary">
                <div><span>School</span><b>{school.name}, {school.city}</b></div>
                <div><span>Administrator</span><b>{admin.name} · {admin.email}</b></div>
                <div><span>Fee payment</span><b>{FEE_CHOICES.find((c) => c.value === school.feeCollection)!.label}</b></div>
                <div><span>Plan</span><b>{plan.name}{price.total > 0 ? ` · ${cycle} · ${count} students` : ` · free for ${plan.trialDays} days`}</b></div>
                <div className="total"><span>{price.total > 0 ? 'You pay now' : 'Amount'}</span><b>{inr(order?.amountPaise ?? price.total)}</b></div>
              </div>
              {price.total > 0 && <div className="tiny muted">Includes GST {q.data.gstPercent}%. One-time payment for the period; it does not renew by itself.</div>}
              <label className="check"><input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} required />
                <span>I accept the terms of service and privacy policy, and I am authorised to register this school.</span>
              </label>
              {order?.gateway === 'mock' && (
                <Alert tone="warn" title="Test mode">
                  No money is taken. <Button size="sm" variant="primary" loading={busy} onClick={testPay} style={{ marginTop: 6 }}>Complete test payment</Button>
                </Alert>
              )}
            </>
          )}

          <div className="row between">
            {step > 0 ? <Button variant="ghost" icon={<ArrowLeft />} onClick={() => go(step - 1)}>Back</Button> : <span />}
            {step < 3 ? <Button type="submit" variant="primary" size="lg">Continue <ArrowRight /></Button>
              : order?.gateway !== 'mock' && <Button type="submit" variant="primary" size="lg" icon={<CreditCard />} loading={busy} disabled={!accept}>{price && price.total > 0 ? 'Pay and create school' : 'Create school'}</Button>}
          </div>
        </form>
      )}
    </AuthLayout>
  );
}

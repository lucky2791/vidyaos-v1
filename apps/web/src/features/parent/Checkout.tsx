import { useEffect, useState } from 'react';
import { Building2, CheckCircle2, CreditCard, FileText, ShieldCheck, Smartphone } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api, openPdf } from '@/lib/api';
import { inr } from '@/lib/format';
import { Alert, Button, Field, Input, Modal, Spinner, errorMessage } from '@/ui';

interface Order { orderId: string; gateway: 'mock' | 'razorpay'; keyId: string | null; amountPaise: number; invoice: { id: string; number: string; period: string }; student: string; schoolName: string }
type Step = 'amount' | 'creating' | 'choose' | 'processing' | 'success' | 'error';

declare global { interface Window { Razorpay?: any } }

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Razorpay. Check your internet connection.'));
    document.body.appendChild(s);
  });
}

const METHODS = [
  { id: 'upi', label: 'UPI', sub: 'GPay, PhonePe, Paytm, BHIM', icon: Smartphone },
  { id: 'card', label: 'Debit / credit card', sub: 'Visa, Mastercard, RuPay', icon: CreditCard },
  { id: 'netbanking', label: 'Net banking', sub: 'All major banks', icon: Building2 },
] as const;

/**
 * Fee checkout. Creates a gateway order, then:
 *  - Razorpay: opens Razorpay Checkout and verifies the signature on the server.
 *  - Test gateway: shows a clearly-labelled demo checkout that follows the same verify flow.
 */
export function Checkout({ invoice, onClose }: { invoice: { id: string; number: string; balancePaise: number; studentName?: string; periodLabel?: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>('amount');
  const [amount, setAmount] = useState(String(invoice.balancePaise / 100));
  const [order, setOrder] = useState<Order | null>(null);
  const [method, setMethod] = useState<(typeof METHODS)[number]['id']>('upi');
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ paymentId: string; receiptNo: string } | null>(null);

  const finish = async (payload: { orderId: string; paymentId: string; signature: string }) => {
    setStep('processing');
    try {
      const r = await api('/payments/verify', { body: payload });
      setReceipt({ paymentId: r.paymentId, receiptNo: r.receiptNo });
      setStep('success');
      for (const k of ['parent-home', 'parent-invoices', 'parent-payments', 'notifications']) void qc.invalidateQueries({ queryKey: [k] });
    } catch (e) { setError(errorMessage(e)); setStep('error'); }
  };

  const start = async () => {
    setStep('creating'); setError(null);
    try {
      const paise = Math.round(Number(amount) * 100);
      const o = await api<Order>('/payments/orders', { body: { invoiceId: invoice.id, amountPaise: paise } });
      setOrder(o);
      if (o.gateway === 'razorpay') {
        await loadRazorpay();
        const rzp = new window.Razorpay({
          key: o.keyId, order_id: o.orderId, amount: o.amountPaise, currency: 'INR', name: o.schoolName,
          description: `${o.invoice.period} · ${o.student}`, theme: { color: getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#2D5BFF' },
          handler: (resp: any) => finish({ orderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature }),
          modal: { ondismiss: () => setStep('amount') },
        });
        rzp.open();
        setStep('amount');
      } else setStep('choose');
    } catch (e) { setError(errorMessage(e)); setStep('error'); }
  };

  const payTest = async (outcome: 'success' | 'failure') => {
    if (!order) return;
    setStep('processing');
    try {
      const r = await api(`/payments/mock/${order.orderId}/complete`, { body: { method, outcome } });
      await finish(r);
    } catch (e) { setError(errorMessage(e)); setStep('error'); }
  };

  useEffect(() => { setError(null); }, [amount]);
  const title = step === 'success' ? 'Payment successful' : step === 'choose' ? 'Choose payment method' : 'Pay school fees';
  const balance = invoice.balancePaise / 100;
  const amountValid = Number(amount) >= 1 && Number(amount) <= balance;

  return (
    <Modal open onClose={onClose} title={title}
      footer={
        step === 'amount' ? <Button variant="primary" size="lg" block disabled={!amountValid} onClick={start}>Continue to pay {amountValid ? inr(Math.round(Number(amount) * 100)) : ''}</Button>
          : step === 'choose' ? <div className="col gap-4" style={{ width: '100%' }}><Button variant="primary" size="lg" block onClick={() => payTest('success')}>Pay {inr(order!.amountPaise)}</Button><Button variant="ghost" size="sm" onClick={() => payTest('failure')}>Simulate a failed payment</Button></div>
            : step === 'success' ? <><Button onClick={onClose}>Done</Button><Button variant="primary" icon={<FileText />} onClick={() => openPdf(`/fees/payments/${receipt!.paymentId}/receipt.pdf`)}>View receipt</Button></>
              : step === 'error' ? <><Button onClick={onClose}>Close</Button><Button variant="primary" onClick={() => setStep('amount')}>Try again</Button></> : undefined
      }>
      {step === 'amount' && (
        <div className="col gap-16">
          <div className="center">
            <div className="small muted">{invoice.studentName} · {invoice.periodLabel ?? invoice.number}</div>
            <div className="pay-amount mt-4">{inr(invoice.balancePaise)}</div>
            <div className="tiny muted">Balance due on {invoice.number}</div>
          </div>
          <Field label="Amount to pay (₹)" hint="You can pay part of the balance if your school allows it." htmlFor="pay-amt">
            <Input id="pay-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} invalid={!amountValid} />
          </Field>
          <div className="row small muted gap-4"><ShieldCheck size={14} />Secured payment · receipt in the app instantly</div>
        </div>
      )}
      {(step === 'creating' || step === 'processing') && <Spinner label={step === 'creating' ? 'Starting secure checkout' : 'Confirming payment with the bank'} />}
      {step === 'choose' && order && (
        <div className="col gap-12">
          <Alert tone="warn" title="Test payment gateway">This school is in demo mode. No real money is charged. Switch to Razorpay in Settings → Payments.</Alert>
          <div className="pay-methods">
            {METHODS.map((m) => (
              <button key={m.id} type="button" className="pay-method" aria-pressed={method === m.id} onClick={() => setMethod(m.id)}>
                <span className="m-icon"><m.icon /></span>
                <span className="grow"><span className="bold" style={{ display: 'block' }}>{m.label}</span><span className="tiny muted">{m.sub}</span></span>
              </button>
            ))}
          </div>
        </div>
      )}
      {step === 'success' && receipt && (
        <div className="center col" style={{ alignItems: 'center' }}>
          <div className="success-mark"><CheckCircle2 /></div>
          <div className="pay-amount">{inr(order!.amountPaise)}</div>
          <div className="muted mt-4">Paid for {order!.student} · {order!.invoice.period}</div>
          <div className="mono small mt-8">Receipt {receipt.receiptNo}</div>
        </div>
      )}
      {step === 'error' && <Alert tone="bad" title="Payment not completed">{error}</Alert>}
    </Modal>
  );
}

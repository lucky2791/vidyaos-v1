/** Opens the payment window of the gateway the server chose. */
declare global { interface Window { Razorpay?: any; Cashfree?: any } }

export interface CheckoutOrder {
  gateway: 'razorpay' | 'cashfree';
  keyId: string | null;
  orderId: string;
  sessionId?: string;
  mode?: 'sandbox' | 'production';
  amountPaise: number;
  name: string;
  description: string;
  prefill?: { name?: string; email?: string; contact?: string };
}

/** What to send the server for checking. Cashfree needs nothing: the server asks Cashfree itself. */
export type Claim = { paymentId?: string; signature?: string };

const SCRIPTS = { razorpay: 'https://checkout.razorpay.com/v1/checkout.js', cashfree: 'https://sdk.cashfree.com/js/v3/cashfree.js' };

function load(gateway: CheckoutOrder['gateway']) {
  if (gateway === 'razorpay' ? window.Razorpay : window.Cashfree) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPTS[gateway];
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not open the payment window. Check your internet connection.'));
    document.body.appendChild(s);
  });
}

/** Resolves with the claim to check, or null when the person closed the window. */
export async function openCheckout(o: CheckoutOrder): Promise<Claim | null> {
  await load(o.gateway);
  if (o.gateway === 'cashfree') {
    const result = await window.Cashfree({ mode: o.mode ?? 'sandbox' }).checkout({ paymentSessionId: o.sessionId, redirectTarget: '_modal' });
    return result?.error ? null : {};
  }
  return new Promise((resolve) => {
    new window.Razorpay({
      key: o.keyId, order_id: o.orderId, amount: o.amountPaise, currency: 'INR', name: o.name, description: o.description, prefill: o.prefill,
      theme: { color: getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#2D5BFF' },
      handler: (r: any) => resolve({ paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}

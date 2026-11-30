import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Config } from '../../config.js';
import { AppError } from '../../core/errors.js';

/**
 * Payment gateway adapters: Razorpay, Cashfree and the built-in test gateway.
 * `createOrder` starts a payment; `confirm` says whether it really happened:
 *   - Razorpay and test: signature = HMAC_SHA256(order_id + "|" + payment_id, secret)
 *   - Cashfree: the order is looked up on Cashfree's server (the browser is not believed)
 */
export type GatewayName = 'mock' | 'razorpay' | 'cashfree';
export type PayMethod = 'upi' | 'card' | 'netbanking';

export interface Customer { id: string; phone: string | null; name?: string; email?: string | null }
export interface Claim { paymentId?: string; signature?: string }
export interface Confirmed { paymentId: string; amountPaise?: number; method?: PayMethod }

export interface Gateway {
  name: GatewayName;
  keyId: string | null;
  /** Cashfree only: which of its two systems the browser must talk to. */
  mode?: 'sandbox' | 'production';
  createOrder(input: { amountPaise: number; receipt: string; notes: Record<string, string>; customer?: Customer }): Promise<{ id: string; sessionId?: string }>;
  confirm(orderId: string, claim: Claim): Promise<Confirmed | null>;
}

export function hmac(secret: string, data: string, encoding: 'hex' | 'base64' = 'hex') {
  return createHmac('sha256', secret).update(data).digest(encoding);
}

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const refused = async (res: Response) => {
  const text = await res.text().catch(() => '');
  // The gateway's own words are for the server log, not for the person paying.
  console.warn(`payment gateway refused a request: HTTP ${res.status} ${text.slice(0, 300)}`);
  return new AppError(502, 'GATEWAY_ERROR', 'The payment gateway did not accept the request. Please try again.', { status: res.status });
};

const signed = (secret: string) => async (orderId: string, claim: Claim): Promise<Confirmed | null> =>
  claim.paymentId && claim.signature && safeEqual(hmac(secret, `${orderId}|${claim.paymentId}`), claim.signature) ? { paymentId: claim.paymentId } : null;

export function mockGateway(secret: string): Gateway & { sign(orderId: string, paymentId: string): string } {
  return {
    name: 'mock',
    keyId: 'mock_key',
    async createOrder() {
      return { id: `order_mock_${randomBytes(9).toString('hex')}` };
    },
    sign: (orderId, paymentId) => hmac(secret, `${orderId}|${paymentId}`),
    confirm: signed(secret),
  };
}

export function razorpayGateway(keyId: string, keySecret: string): Gateway {
  return {
    name: 'razorpay',
    keyId,
    async createOrder({ amountPaise, receipt, notes }) {
      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'),
        },
        body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt: receipt.slice(0, 40), notes }),
      });
      if (!res.ok) throw await refused(res);
      const body = (await res.json()) as { id: string };
      return { id: body.id };
    },
    confirm: signed(keySecret),
  };
}

export const CASHFREE_API_VERSION = '2026-01-01';
export const cashfreeBase = (mode: 'sandbox' | 'production') => (mode === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg');

/** Cashfree's payment groups, mapped to the methods receipts know. */
export const methodOf = (group: string | undefined): PayMethod =>
  group?.includes('card') ? 'card' : group?.includes('net') ? 'netbanking' : 'upi';

export function cashfreeGateway(appId: string, secretKey: string, mode: 'sandbox' | 'production'): Gateway {
  const headers = { 'content-type': 'application/json', 'x-api-version': CASHFREE_API_VERSION, 'x-client-id': appId, 'x-client-secret': secretKey };
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${cashfreeBase(mode)}${path}`, { ...init, headers, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!res) throw new AppError(502, 'GATEWAY_ERROR', 'The payment gateway could not be reached. Please try again.');
    if (!res.ok) throw await refused(res);
    return res.json() as Promise<any>;
  };
  return {
    name: 'cashfree',
    keyId: appId,
    mode,
    async createOrder({ amountPaise, receipt, customer }) {
      const phone = customer?.phone?.replace(/\D/g, '').slice(-10);
      if (!phone || phone.length !== 10) throw new AppError(400, 'PHONE_NEEDED', 'A mobile number is needed to pay with Cashfree. Add it to the account first.');
      const body = await call('/orders', {
        method: 'POST',
        body: JSON.stringify({
          order_id: `vos_${randomBytes(12).toString('hex')}`,
          order_amount: amountPaise / 100,
          order_currency: 'INR',
          order_note: receipt.slice(0, 100),
          customer_details: {
            customer_id: customer!.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 50).padEnd(3, '0'),
            customer_phone: phone,
            ...(customer!.name && customer!.name.length >= 3 ? { customer_name: customer!.name.slice(0, 100) } : {}),
            ...(customer!.email ? { customer_email: customer!.email.slice(0, 100) } : {}),
          },
        }),
      });
      return { id: body.order_id as string, sessionId: body.payment_session_id as string };
    },
    async confirm(orderId) {
      const order = await call(`/orders/${encodeURIComponent(orderId)}`);
      if (order.order_status !== 'PAID') return null;
      const payments = (await call(`/orders/${encodeURIComponent(orderId)}/payments`)) as { cf_payment_id: string | number; payment_status: string; payment_amount: number; payment_group?: string }[];
      const paid = payments.find((p) => p.payment_status === 'SUCCESS');
      return paid ? { paymentId: `cf_${paid.cf_payment_id}`, amountPaise: Math.round(paid.payment_amount * 100), method: methodOf(paid.payment_group) } : null;
    },
  };
}

/** The test gateway marks fees paid without money: only when switched on, never in production. */
export const testPaymentsAllowed = (config: Config) => config.FEE_TEST_PAYMENTS && config.NODE_ENV !== 'production';
export const notSetUp = () => new AppError(503, 'GATEWAY_NOT_CONFIGURED', 'Online payment is not set up for this school yet. Please pay at the fee counter.');

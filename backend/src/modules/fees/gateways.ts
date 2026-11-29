import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Config } from '../../config.js';
import { AppError } from '../../core/errors.js';

/**
 * Payment gateway adapters. Which one a school uses is a setting (payments.gateway);
 * secrets come from the server environment. Both follow Razorpay's contract:
 *   signature = HMAC_SHA256(order_id + "|" + payment_id, secret)
 */
export interface Gateway {
  name: 'mock' | 'razorpay';
  keyId: string | null;
  createOrder(input: { amountPaise: number; receipt: string; notes: Record<string, string> }): Promise<{ id: string }>;
  verifySignature(orderId: string, paymentId: string, signature: string): boolean;
}

export function hmac(secret: string, data: string) {
  return createHmac('sha256', secret).update(data).digest('hex');
}

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function mockGateway(secret: string): Gateway & { sign(orderId: string, paymentId: string): string } {
  return {
    name: 'mock',
    keyId: 'mock_key',
    async createOrder() {
      return { id: `order_mock_${randomBytes(9).toString('hex')}` };
    },
    sign: (orderId, paymentId) => hmac(secret, `${orderId}|${paymentId}`),
    verifySignature: (orderId, paymentId, signature) => safeEqual(hmac(secret, `${orderId}|${paymentId}`), signature),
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
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new AppError(502, 'GATEWAY_ERROR', 'Payment gateway did not accept the order. Please try again.', { status: res.status, body: text.slice(0, 300) });
      }
      const body = (await res.json()) as { id: string };
      return { id: body.id };
    },
    verifySignature: (orderId, paymentId, signature) => safeEqual(hmac(keySecret, `${orderId}|${paymentId}`), signature),
  };
}

/** The test gateway marks fees paid without money: only when switched on, never in production. */
export const testPaymentsAllowed = (config: Config) => config.FEE_TEST_PAYMENTS && config.NODE_ENV !== 'production';
export const gatewayUsable = (name: string, config: Config) => name !== 'mock' || testPaymentsAllowed(config);
export const notSetUp = () => new AppError(503, 'GATEWAY_NOT_CONFIGURED', 'Online payment is not set up for this school yet. Please pay at the fee counter.');

export function gatewayFor(name: 'mock' | 'razorpay', config: Config): Gateway {
  if (name === 'razorpay') {
    if (!config.RAZORPAY_KEY_ID || !config.RAZORPAY_KEY_SECRET) {
      throw new AppError(503, 'GATEWAY_NOT_CONFIGURED', 'Razorpay is selected but its keys are not set up. Ask the platform administrator.');
    }
    return razorpayGateway(config.RAZORPAY_KEY_ID, config.RAZORPAY_KEY_SECRET);
  }
  return mockGateway(config.MOCK_GATEWAY_SECRET);
}

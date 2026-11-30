import { eq } from 'drizzle-orm';
import type { Config } from '../../config.js';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { schoolGateways } from '../../db/schema.js';
import { decrypt } from '../integrations/integrations.service.js';
import { cashfreeGateway, mockGateway, notSetUp, razorpayGateway, testPaymentsAllowed, type Gateway } from './gateways.js';

/**
 * The gateway that collects a school's fees: the school's own Razorpay or Cashfree
 * account, so money goes straight to the school. The platform's keys are never
 * used for school fees.
 */
export async function schoolKeys(tx: Tx, config: Config, schoolId: string) {
  const [row] = await orm(tx).select({
    provider: schoolGateways.provider, mode: schoolGateways.mode, keyId: schoolGateways.keyId, keySecret: schoolGateways.keySecret, webhookSecret: schoolGateways.webhookSecret,
  }).from(schoolGateways).where(eq(schoolGateways.schoolId, schoolId));
  if (!row) return null;
  const keySecret = decrypt(config, row.keySecret);
  const known = { provider: row.provider as 'razorpay' | 'cashfree', mode: row.mode as 'sandbox' | 'production' };
  return keySecret ? { ...row, ...known, keySecret, webhookSecret: row.webhookSecret ? decrypt(config, row.webhookSecret) : null } : null;
}

export async function onlinePaymentReady(tx: Tx, config: Config, schoolId: string, name: string) {
  return name === 'mock' ? testPaymentsAllowed(config) : (await schoolKeys(tx, config, schoolId))?.provider === name;
}

export async function schoolGateway(tx: Tx, config: Config, schoolId: string, name: string): Promise<Gateway> {
  if (name === 'mock') {
    if (!testPaymentsAllowed(config)) throw notSetUp();
    return mockGateway(config.MOCK_GATEWAY_SECRET);
  }
  const keys = await schoolKeys(tx, config, schoolId);
  if (!keys || keys.provider !== name) throw notSetUp();
  return keys.provider === 'cashfree' ? cashfreeGateway(keys.keyId, keys.keySecret, keys.mode) : razorpayGateway(keys.keyId, keys.keySecret);
}

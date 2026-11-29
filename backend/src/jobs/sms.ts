import type { Config } from '../config.js';

/**
 * SMS delivery adapter, chosen by SMS_PROVIDER:
 *  - log:     prints the message (development, demos)
 *  - webhook: POSTs JSON to SMS_WEBHOOK_URL — point it at your DLT-registered provider
 *             or a small bridge (MSG91, Gupshup, Twilio...). Template id/vars are included.
 */
export async function sendSms(config: Config, log: (msg: string) => void, to: string, message: string, template: string, vars: Record<string, string>) {
  if (config.SMS_PROVIDER === 'log' || !config.SMS_WEBHOOK_URL) {
    log(`[sms:${template}] to ${to}: ${message}`);
    return;
  }
  const res = await fetch(config.SMS_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(config.SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${config.SMS_WEBHOOK_TOKEN}` } : {}) },
    body: JSON.stringify({ to, message, template, vars }),
  });
  if (!res.ok) throw new Error(`SMS webhook failed with HTTP ${res.status}`);
}

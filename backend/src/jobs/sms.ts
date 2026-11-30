import { DEFAULT_OTP_TEMPLATE } from '../modules/integrations/fields.js';
import type { Runtime } from '../modules/integrations/integrations.service.js';

/**
 * SMS delivery by the provider chosen on the Integrations screen:
 *  - log:        prints the message (development, demos)
 *  - smsfortius: smsfortius.net, with the DLT-approved OTP template
 *  - fast2sms:   Fast2SMS DLT route
 *  - twilio:     Twilio Messages API
 *  - webhook:    POSTs JSON to your own address (MSG91, Gupshup or a bridge)
 * Request details are never logged: they carry passwords and login codes.
 */
export async function sendSms(rc: Runtime, log: (msg: string) => void, to: string, message: string, template: string, vars: Record<string, string>) {
  const k = rc.keys;
  const digits = to.replace(/\D/g, '');
  const indian = digits.length === 10 ? `91${digits}` : digits;
  const fail = (what: string) => new Error(`SMS was not accepted: ${what}`);
  const need = (...names: string[]) => {
    const missing = names.filter((n) => !k[n]);
    if (missing.length) throw fail(`not set up (${missing.join(', ')})`);
  };
  const send = (url: string, init: RequestInit = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  // DLT providers send only the approved wording, so a code is placed into the template.
  const code = vars.code;

  switch (rc.SMS_PROVIDER) {
    case 'smsfortius': {
      need('sms.fortius_user', 'sms.fortius_password', 'sms.fortius_sender');
      // Other messages arrive already worded from their approved template.
      const text = code ? (k['sms.otp_template'] ?? DEFAULT_OTP_TEMPLATE).replace('{#var#}', code) : message;
      const query = new URLSearchParams({
        user: k['sms.fortius_user']!, password: k['sms.fortius_password']!, senderid: k['sms.fortius_sender']!,
        // DCS 0 is plain text; 8 is needed only for Hindi and other scripts.
        channel: 'Trans', DCS: /^[\x20-\x7e\r\n]*$/.test(text) ? '0' : '8', flashsms: '0', number: indian, text, route: k['sms.fortius_route'] ?? '02',
      });
      const res = await send(`https://smsfortius.net/api/mt/SendSMS?${query}`);
      const body = (await res.json().catch(() => null)) as { ErrorCode?: string; ErrorMessage?: string } | null;
      if (!res.ok || body?.ErrorCode !== '000') throw fail(body?.ErrorMessage ?? `HTTP ${res.status}`);
      return;
    }
    case 'fast2sms': {
      const templateKey = template === 'otp' ? 'sms.fast2sms_template' : `sms.${template}_id`;
      need('sms.fast2sms_key', 'sms.fast2sms_sender', templateKey);
      const res = await send('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST', headers: { Authorization: k['sms.fast2sms_key']!, 'content-type': 'application/json' },
        body: JSON.stringify({ route: 'dlt', sender_id: k['sms.fast2sms_sender'], message: Number(k[templateKey]), variables_values: code ?? Object.values(vars).join('|'), numbers: digits.slice(-10) }),
      });
      const body = (await res.json().catch(() => null)) as { return?: boolean; message?: unknown } | null;
      if (!res.ok || body?.return !== true) throw fail(String(body?.message ?? `HTTP ${res.status}`));
      return;
    }
    case 'twilio': {
      need('sms.twilio_sid', 'sms.twilio_token', 'sms.twilio_from');
      const sid = k['sms.twilio_sid']!;
      const from = k['sms.twilio_from']!;
      const res = await send(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: 'Basic ' + Buffer.from(`${k['sms.twilio_key'] ?? sid}:${k['sms.twilio_token']}`).toString('base64'), 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: `+${indian}`, ...(from.startsWith('MG') ? { MessagingServiceSid: from } : { From: from }), Body: message }),
      });
      if (!res.ok) throw fail(`HTTP ${res.status}`);
      return;
    }
    case 'webhook': {
      if (!rc.SMS_WEBHOOK_URL) break;
      const res = await send(rc.SMS_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(rc.SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${rc.SMS_WEBHOOK_TOKEN}` } : {}) },
        body: JSON.stringify({ to, message, template, vars }),
      });
      if (!res.ok) throw new Error(`SMS webhook failed with HTTP ${res.status}`);
      return;
    }
  }
  log(`[sms:${template}] to ${to}: ${message}`);
}

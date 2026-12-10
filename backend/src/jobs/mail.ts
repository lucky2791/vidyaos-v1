import nodemailer from 'nodemailer';
import type { Runtime } from '../modules/integrations/integrations.service.js';

export interface Mail { to: string; subject: string; text: string; html?: string }

/** True when real email can be sent (otherwise messages only reach the server log). */
export const mailReady = (rc: Runtime) => (rc.keys['mail.provider'] ?? 'log') !== 'log' && !!rc.keys['mail.from'];

/** Email by the provider chosen on the Integrations screen. Contents are never logged except in "log" mode. */
export async function sendMail(rc: Runtime, log: (msg: string) => void, mail: Mail) {
  const k = rc.keys;
  const provider = k['mail.provider'] ?? 'log';
  if (provider === 'log') return log(`[mail] to ${mail.to}: ${mail.subject}\n${mail.text}`);
  const from = k['mail.from'];
  if (!from) throw new Error('Email was not sent: the From address is not set.');
  const name = k['mail.from_name'] ?? 'VidyaOS';
  const need = (key: string) => {
    if (!k[key]) throw new Error(`Email was not sent: not set up (${key}).`);
    return k[key]!;
  };
  const post = async (url: string, headers: Record<string, string>, body: unknown) => {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Email was not accepted: HTTP ${res.status}`);
    return res;
  };

  switch (provider) {
    case 'smtp': {
      const port = Number(k['mail.smtp_port'] ?? 587);
      const transport = nodemailer.createTransport({
        host: need('mail.smtp_host'), port, secure: port === 465, requireTLS: port !== 465,
        auth: k['mail.smtp_user'] ? { user: k['mail.smtp_user'], pass: k['mail.smtp_password'] ?? '' } : undefined,
        connectionTimeout: 20_000, greetingTimeout: 20_000, socketTimeout: 30_000,
      });
      await transport.sendMail({ from: { name, address: from }, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
      return;
    }
    case 'resend':
      await post('https://api.resend.com/emails', { Authorization: `Bearer ${need('mail.resend_key')}` }, { from: `${name} <${from}>`, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html });
      return;
    case 'sendgrid':
      await post('https://api.sendgrid.com/v3/mail/send', { Authorization: `Bearer ${need('mail.sendgrid_key')}` }, {
        personalizations: [{ to: [{ email: mail.to }] }], from: { email: from, name }, subject: mail.subject, content: [{ type: 'text/plain', value: mail.text }, ...(mail.html ? [{ type: 'text/html', value: mail.html }] : [])],
      });
      return;
    case 'brevo':
      await post('https://api.brevo.com/v3/smtp/email', { 'api-key': need('mail.brevo_key') }, { sender: { email: from, name }, to: [{ email: mail.to }], subject: mail.subject, textContent: mail.text, htmlContent: mail.html ?? `<pre style="font-family:inherit">${mail.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>` });
      return;
    case 'postmark': {
      const res = await post('https://api.postmarkapp.com/email', { 'X-Postmark-Server-Token': need('mail.postmark_token') }, { From: `${name} <${from}>`, To: mail.to, Subject: mail.subject, TextBody: mail.text, HtmlBody: mail.html });
      const body = (await res.json().catch(() => null)) as { ErrorCode?: number; Message?: string } | null;
      if (body?.ErrorCode !== 0) throw new Error(`Email was not accepted: ${body?.Message ?? 'unknown error'}`);
      return;
    }
    default:
      throw new Error(`Email was not sent: unknown provider "${provider}".`);
  }
}

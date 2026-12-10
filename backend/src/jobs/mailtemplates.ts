import type { Mail } from './mail.js';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const DEFAULT_COLOR = '#2D5BFF';

/**
 * The password reset email. Mail programs ignore stylesheets, so the layout is a
 * table with inline styles; the plain text says the same for those without HTML.
 */
export function resetCodeMail(o: { to: string; code: string; name?: string | null; school?: string | null; color?: string | null; minutes: number }): Mail {
  const brand = o.school || 'VidyaOS';
  const color = o.color && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : DEFAULT_COLOR;
  const hello = o.name ? `Dear ${o.name},` : 'Hello,';
  const text = [
    hello,
    '',
    `Your password reset code for ${brand} is ${o.code}.`,
    `It is valid for ${o.minutes} minutes. Enter it on the sign-in page and choose a new password.`,
    'Do not share this code with anyone.',
    '',
    'If you did not ask for it, ignore this email: your password is unchanged.',
    '',
    'VidyaOS · Ethersoftex Private Limited',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f5f8;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c2030;">
<div style="display:none;max-height:0;overflow:hidden;">Your reset code is valid for ${o.minutes} minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f8;"><tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e4e6ee;border-radius:12px;overflow:hidden;">
    <tr><td style="background:${color};padding:20px 28px;color:#ffffff;font-size:18px;font-weight:600;">${esc(brand)}</td></tr>
    <tr><td style="padding:28px;">
      <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;">Reset your password</h1>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${esc(hello)}</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6;">Use this code on the sign-in page, then choose a new password.</p>
      <div style="margin:0 0 20px;padding:18px;background:#f4f5f8;border-radius:10px;text-align:center;font-family:Consolas,Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:8px;">${esc(o.code)}</div>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#5a6072;">The code is valid for <b>${o.minutes} minutes</b>. Do not share it with anyone.</p>
      <p style="margin:0;padding-top:16px;border-top:1px solid #e4e6ee;font-size:13px;line-height:1.6;color:#7a8092;">If you did not ask for this, ignore this email: your password is unchanged.</p>
    </td></tr>
  </table>
  <p style="margin:16px 0 0;font-size:12px;color:#8a90a2;">VidyaOS · Ethersoftex Private Limited</p>
</td></tr></table>
</body></html>`;

  return { to: o.to, subject: `${o.code} is your ${brand} password reset code`, text, html };
}

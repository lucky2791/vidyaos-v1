import { z } from 'zod';

import { API_URL } from '@/lib/config';

/** Demo requests: checked, rate limited, saved by the API and emailed through Resend when set up. */
const line = (max: number) => z.string().trim().max(max);
const schema = z.object({
  name: line(80).min(2), role: z.enum(['Owner', 'Principal', 'Admin', 'Other']), school: line(120).min(3), city: line(80).min(2), students: line(30),
  phone: z.string().trim().regex(/^(\+?91[ -]?)?[6-9]\d{9}$/, 'Enter a 10-digit mobile number.'),
  email: z.union([z.literal(''), z.string().trim().email().max(120)]).default(''), time: line(30).default(''), message: line(1000).default(''),
  website: z.string().max(0).default(''),
  utmSource: line(200).default(''), utmMedium: line(200).default(''), utmCampaign: line(200).default(''), landingPage: line(200).default(''), referrer: line(200).default(''),
});

// Per server instance: enough to stop casual abuse.
const hits = new Map<string, { count: number; until: number }>();
function limited(key: string) {
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const h = hits.get(key);
  if (!h || h.until < now) { hits.set(key, { count: 1, until: now + 10 * 60_000 }); return false; }
  return ++h.count > 5;
}

const reply = (status: number, message: string) => Response.json({ ok: status < 300, message }, { status });

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  if (limited(ip)) return reply(429, 'Too many requests. Please try again later.');
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply(400, parsed.error.issues[0]?.path[0] === 'phone' ? 'Enter a 10-digit mobile number.' : 'Please fill in your name, role, school, city and mobile number.');
  const { website, ...lead } = parsed.data;

  const saved = await fetch(`${API_URL}/api/public/leads`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip === 'local' ? '127.0.0.1' : ip },
    body: JSON.stringify(lead), signal: AbortSignal.timeout(8000),
  }).then((r) => r.ok).catch(() => false);

  const key = process.env.RESEND_API_KEY;
  const to = process.env.LEAD_TO_EMAIL;
  const done = () => reply(200, 'We will call you within 1 working day.');
  if (!key || !to) {
    if (saved) return done();
    // Better to say so than to pretend the request arrived.
    console.error('Demo request lost: the API did not accept it and email is not set up.');
    return reply(503, 'Could not take your request just now.');
  }
  const text = Object.entries(lead).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: process.env.LEAD_FROM_EMAIL || 'VidyaOS website <onboarding@resend.dev>', to: [to], reply_to: lead.email || undefined, subject: `Demo request: ${lead.school}, ${lead.city}`.replace(/[\r\n]+/g, ' '), text }),
  }).catch(() => null);
  if (!res?.ok && !saved) return reply(502, 'Could not send your request just now.');
  return done();
}

import type { Config } from '../../config.js';

/**
 * Every outside service the platform admin can set up. A field with `showWhen`
 * belongs to one choice of a provider and is only shown for it.
 */
export type Group = 'sms' | 'mail' | 'payments' | 'razorpay' | 'cashfree' | 'push' | 'storage' | 'ai';

export interface Field {
  key: string;
  group: Group;
  label: string;
  type: 'text' | 'secret' | 'select' | 'number';
  /** Environment variable this field overrides. */
  env?: keyof Config;
  options?: { value: string; label: string }[];
  help?: string;
  showWhen?: { key: string; in: string[] };
  /** What is checked before saving. */
  check?: 'url' | 'email';
}

export const AI_MODELS = [
  { value: 'claude-opus-5-5', label: 'Claude Opus 5.5 (best quality)' },
  { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (cheaper)' },
  { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (cheapest)' },
];
export const DEFAULT_AI_LIMIT = 100;

/** The company's DLT-approved login OTP wording. Operators refuse any other text. */
export const DEFAULT_OTP_TEMPLATE = "Dear Customer, Your login OTP is {#var#}. Don't share with anyone. Ethersoftex Private Limited.";

/**
 * Messages to parents. Each needs its own DLT-approved template before a real
 * provider accepts it; `draft` is wording to register. Blanks are filled in the order of `vars`.
 */
export const PARENT_SMS = {
  absent: { setting: 'notifications.sms_absent', label: 'Absent', vars: ['student', 'date', 'school'],
    draft: 'Dear Parent, {#var#} was marked absent on {#var#}. Please contact {#var#} if this is wrong.' },
  fee_due: { setting: 'notifications.sms_fee_due', label: 'Fee reminder', vars: ['amount', 'student', 'date', 'school'],
    draft: 'Dear Parent, fee of {#var#} for {#var#} is due on {#var#}. {#var#}' },
  fee_received: { setting: 'notifications.sms_fee_received', label: 'Fee receipt', vars: ['amount', 'student', 'receipt', 'school'],
    draft: 'Dear Parent, we received {#var#} for {#var#}. Receipt {#var#}. {#var#}' },
  welcome: { setting: 'notifications.sms_welcome', label: 'New parent login', vars: ['student', 'school', 'link'],
    draft: 'Dear Parent, see {#var#} on the {#var#} parent app. Sign in with this mobile number: {#var#}' },
  notice: { setting: 'notifications.sms_urgent_notice', label: 'Urgent notice', vars: ['title', 'school'],
    draft: 'Notice: {#var#}. Please open the parent app for details. {#var#}' },
} as const;
export type ParentSmsKind = keyof typeof PARENT_SMS;

const when = (key: string, ...values: string[]) => ({ key, in: values });
const sms = (value: string) => when('sms.provider', value);
const mail = (value: string) => when('mail.provider', value);
const store = (value: string) => when('storage.provider', value);
const ai = (value: string) => when('ai.provider', value);

/** AI providers: Claude, and others that accept the OpenAI chat format. */
export const AI_PROVIDERS = [
  { value: 'anthropic', label: 'Anthropic (Claude)' }, { value: 'openai', label: 'OpenAI' }, { value: 'gemini', label: 'Google Gemini' }, { value: 'groq', label: 'Groq' },
  { value: 'mistral', label: 'Mistral' }, { value: 'openrouter', label: 'OpenRouter (many models)' }, { value: 'deepseek', label: 'DeepSeek' }, { value: 'custom', label: 'Other (OpenAI-compatible address)' },
];
const otherAi = AI_PROVIDERS.slice(1).flatMap((p): Field[] => [
  { key: `ai.${p.value}_key`, group: 'ai', label: 'API key', type: 'secret', showWhen: ai(p.value) },
  { key: `ai.${p.value}_model`, group: 'ai', label: 'Model name', type: 'text', showWhen: ai(p.value), help: 'Copy the exact model name from the provider\'s documentation.' },
]);

export const FIELDS: Field[] = [
  // ── SMS ────────────────────────────────────────────────────────────────
  { key: 'sms.provider', group: 'sms', label: 'Provider', type: 'select', env: 'SMS_PROVIDER', options: [
    { value: 'log', label: 'Off (demo: write to server log)' }, { value: 'smsfortius', label: 'SMS Fortius' }, { value: 'fast2sms', label: 'Fast2SMS (DLT)' },
    { value: 'twilio', label: 'Twilio' }, { value: 'webhook', label: 'Own webhook (MSG91, Gupshup or any other)' },
  ] },
  { key: 'sms.fortius_user', group: 'sms', label: 'User name', type: 'text', showWhen: sms('smsfortius') },
  { key: 'sms.fortius_password', group: 'sms', label: 'Password', type: 'secret', showWhen: sms('smsfortius') },
  { key: 'sms.fortius_sender', group: 'sms', label: 'Sender ID', type: 'text', showWhen: sms('smsfortius'), help: 'For example ESOFTX.' },
  { key: 'sms.fortius_route', group: 'sms', label: 'Route', type: 'text', showWhen: sms('smsfortius'), help: 'Default 02 (transactional).' },
  { key: 'sms.otp_template', group: 'sms', label: 'OTP message (DLT template)', type: 'text', showWhen: sms('smsfortius'), help: `{#var#} is replaced by the code. It must match your approved template exactly. Default: ${DEFAULT_OTP_TEMPLATE}` },
  { key: 'sms.fast2sms_key', group: 'sms', label: 'API key', type: 'secret', showWhen: sms('fast2sms') },
  { key: 'sms.fast2sms_sender', group: 'sms', label: 'Sender ID', type: 'text', showWhen: sms('fast2sms') },
  { key: 'sms.fast2sms_template', group: 'sms', label: 'OTP template (message) ID', type: 'text', showWhen: sms('fast2sms') },
  { key: 'sms.twilio_sid', group: 'sms', label: 'Account SID', type: 'text', showWhen: sms('twilio') },
  { key: 'sms.twilio_key', group: 'sms', label: 'API key SID', type: 'text', showWhen: sms('twilio'), help: 'Empty uses the Account SID with the auth token.' },
  { key: 'sms.twilio_token', group: 'sms', label: 'API key secret or auth token', type: 'secret', showWhen: sms('twilio') },
  { key: 'sms.twilio_from', group: 'sms', label: 'From number or Messaging Service SID', type: 'text', showWhen: sms('twilio') },
  { key: 'sms.webhook_url', group: 'sms', label: 'Webhook URL', type: 'text', env: 'SMS_WEBHOOK_URL', check: 'url', showWhen: sms('webhook'), help: 'Receives {to, message, template, vars}.' },
  { key: 'sms.webhook_token', group: 'sms', label: 'Webhook token', type: 'secret', env: 'SMS_WEBHOOK_TOKEN', showWhen: sms('webhook') },
  ...Object.entries(PARENT_SMS).flatMap(([kind, d]): Field[] => [
    { key: `sms.${kind}_text`, group: 'sms', label: `${d.label} message (DLT template)`, type: 'text', showWhen: when('sms.provider', 'smsfortius', 'twilio', 'webhook'),
      help: `Blanks in order: ${d.vars.join(', ')}. Wording to register: ${d.draft}` },
    { key: `sms.${kind}_id`, group: 'sms', label: `${d.label} template (message) ID`, type: 'text', showWhen: sms('fast2sms'),
      help: `Variables in order: ${d.vars.join(', ')}. Wording to register: ${d.draft}` },
  ]),

  // ── Email ──────────────────────────────────────────────────────────────
  { key: 'mail.provider', group: 'mail', label: 'Provider', type: 'select', options: [
    { value: 'log', label: 'Off (demo: write to server log)' }, { value: 'smtp', label: 'SMTP (Gmail, Zoho, Mailgun, Amazon SES or any other)' },
    { value: 'resend', label: 'Resend' }, { value: 'sendgrid', label: 'SendGrid' }, { value: 'brevo', label: 'Brevo' }, { value: 'postmark', label: 'Postmark' },
  ] },
  { key: 'mail.from', group: 'mail', label: 'From address', type: 'text', check: 'email', showWhen: when('mail.provider', 'smtp', 'resend', 'sendgrid', 'brevo', 'postmark'), help: 'Must be a sender your provider has verified.' },
  { key: 'mail.from_name', group: 'mail', label: 'From name', type: 'text', showWhen: when('mail.provider', 'smtp', 'resend', 'sendgrid', 'brevo', 'postmark') },
  { key: 'mail.smtp_host', group: 'mail', label: 'SMTP server', type: 'text', showWhen: mail('smtp') },
  { key: 'mail.smtp_port', group: 'mail', label: 'Port', type: 'number', showWhen: mail('smtp'), help: '587 (STARTTLS, default) or 465 (TLS).' },
  { key: 'mail.smtp_user', group: 'mail', label: 'User name', type: 'text', showWhen: mail('smtp') },
  { key: 'mail.smtp_password', group: 'mail', label: 'Password', type: 'secret', showWhen: mail('smtp') },
  { key: 'mail.resend_key', group: 'mail', label: 'API key', type: 'secret', showWhen: mail('resend') },
  { key: 'mail.sendgrid_key', group: 'mail', label: 'API key', type: 'secret', showWhen: mail('sendgrid') },
  { key: 'mail.brevo_key', group: 'mail', label: 'API key', type: 'secret', showWhen: mail('brevo') },
  { key: 'mail.postmark_token', group: 'mail', label: 'Server token', type: 'secret', showWhen: mail('postmark') },

  // ── Plan payments (website signup and renewals) ────────────────────────
  { key: 'payments.provider', group: 'payments', label: 'Gateway for plan payments', type: 'select', options: [{ value: 'razorpay', label: 'Razorpay' }, { value: 'cashfree', label: 'Cashfree' }],
    help: 'Without saved keys for the chosen one, only test payments work (never in production). Schools collect fees with their own accounts.' },
  { key: 'cashfree.mode', group: 'cashfree', label: 'Mode', type: 'select', options: [{ value: 'sandbox', label: 'Test (sandbox)' }, { value: 'production', label: 'Live' }] },
  { key: 'cashfree.app_id', group: 'cashfree', label: 'App ID', type: 'text' },
  { key: 'cashfree.secret_key', group: 'cashfree', label: 'Secret key', type: 'secret' },

  // ── Razorpay ───────────────────────────────────────────────────────────
  { key: 'razorpay.key_id', group: 'razorpay', label: 'Key ID', type: 'text', env: 'RAZORPAY_KEY_ID', help: 'Your own account, for VidyaOS plan payments only. Each school adds its own keys for fees.' },
  { key: 'razorpay.key_secret', group: 'razorpay', label: 'Key secret', type: 'secret', env: 'RAZORPAY_KEY_SECRET' },
  { key: 'razorpay.webhook_secret', group: 'razorpay', label: 'Webhook secret', type: 'secret', env: 'RAZORPAY_WEBHOOK_SECRET' },

  // ── Push ───────────────────────────────────────────────────────────────
  { key: 'push.public_key', group: 'push', label: 'VAPID public key', type: 'text', env: 'VAPID_PUBLIC_KEY' },
  { key: 'push.private_key', group: 'push', label: 'VAPID private key', type: 'secret', env: 'VAPID_PRIVATE_KEY' },
  { key: 'push.subject', group: 'push', label: 'Contact (mailto: or https:)', type: 'text', env: 'VAPID_SUBJECT' },

  // ── Pictures ───────────────────────────────────────────────────────────
  { key: 'storage.provider', group: 'storage', label: 'Where pictures are kept', type: 'select', options: [
    { value: 'db', label: 'Database (default, nothing to set up)' }, { value: 'disk', label: 'Folder on this server' },
    { value: 's3', label: 'S3-compatible: Amazon S3, Cloudflare R2, Spaces, Wasabi, Backblaze B2, Google Cloud, Supabase, MinIO' },
    { value: 'cloudinary', label: 'Cloudinary' }, { value: 'azure', label: 'Azure Blob storage' },
  ] },
  { key: 'storage.s3_endpoint', group: 'storage', label: 'Endpoint address', type: 'text', check: 'url', showWhen: store('s3'), help: 'Empty for Amazon S3. R2: https://<account>.r2.cloudflarestorage.com · Google: https://storage.googleapis.com (use HMAC keys).' },
  { key: 'storage.s3_region', group: 'storage', label: 'Region', type: 'text', showWhen: store('s3'), help: 'For example ap-south-1; "auto" for R2.' },
  { key: 'storage.s3_bucket', group: 'storage', label: 'Bucket', type: 'text', showWhen: store('s3') },
  { key: 'storage.s3_key', group: 'storage', label: 'Access key ID', type: 'text', showWhen: store('s3') },
  { key: 'storage.s3_secret', group: 'storage', label: 'Secret access key', type: 'secret', showWhen: store('s3') },
  { key: 'storage.cloudinary_cloud', group: 'storage', label: 'Cloud name', type: 'text', showWhen: store('cloudinary') },
  { key: 'storage.cloudinary_key', group: 'storage', label: 'API key', type: 'text', showWhen: store('cloudinary') },
  { key: 'storage.cloudinary_secret', group: 'storage', label: 'API secret', type: 'secret', showWhen: store('cloudinary') },
  { key: 'storage.azure_sas_url', group: 'storage', label: 'Container SAS address', type: 'secret', showWhen: store('azure'), help: 'A container URL with a SAS token that may read, write and delete.' },

  // ── AI ─────────────────────────────────────────────────────────────────
  { key: 'ai.provider', group: 'ai', label: 'Provider', type: 'select', options: AI_PROVIDERS },
  { key: 'ai.api_key', group: 'ai', label: 'Anthropic API key', type: 'secret', showWhen: ai('anthropic'), help: 'AI features stay hidden until a key is saved.' },
  { key: 'ai.model', group: 'ai', label: 'Model', type: 'select', options: AI_MODELS, showWhen: ai('anthropic') },
  { key: 'ai.custom_url', group: 'ai', label: 'Address (ends before /chat/completions)', type: 'text', check: 'url', showWhen: ai('custom') },
  ...otherAi,
  { key: 'ai.monthly_limit', group: 'ai', label: 'AI requests per school per month', type: 'number', help: `0 turns AI off. Default ${DEFAULT_AI_LIMIT}.` },
];

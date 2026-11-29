import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { Config } from '../../config.js';
import type { Db, Tx } from '../../core/db.js';

/**
 * Keys of outside services, editable by the platform admin. A saved value takes priority
 * over the server environment; secrets are encrypted at rest and never sent back.
 */
export type Group = 'sms' | 'razorpay' | 'push' | 'ai';

export interface Field {
  key: string;
  group: Group;
  label: string;
  type: 'text' | 'secret' | 'select' | 'number';
  /** Environment variable this field overrides. */
  env?: keyof Config;
  options?: { value: string; label: string }[];
  help?: string;
}

export const AI_MODELS = [
  { value: 'claude-opus-5-5', label: 'Claude Opus 5.5 (best quality)' },
  { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (cheaper)' },
  { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (cheapest)' },
];
export const DEFAULT_AI_LIMIT = 100;

export const FIELDS: Field[] = [
  { key: 'sms.provider', group: 'sms', label: 'Delivery', type: 'select', env: 'SMS_PROVIDER', options: [{ value: 'log', label: 'Off (write to server log)' }, { value: 'webhook', label: 'Send through webhook' }] },
  { key: 'sms.webhook_url', group: 'sms', label: 'Webhook URL', type: 'text', env: 'SMS_WEBHOOK_URL', help: 'Your DLT-registered SMS provider or bridge.' },
  { key: 'sms.webhook_token', group: 'sms', label: 'Webhook token', type: 'secret', env: 'SMS_WEBHOOK_TOKEN' },
  { key: 'razorpay.key_id', group: 'razorpay', label: 'Key ID', type: 'text', env: 'RAZORPAY_KEY_ID', help: 'Your own account, for VidyaOS plan payments only. Each school adds its own keys for fees.' },
  { key: 'razorpay.key_secret', group: 'razorpay', label: 'Key secret', type: 'secret', env: 'RAZORPAY_KEY_SECRET' },
  { key: 'razorpay.webhook_secret', group: 'razorpay', label: 'Webhook secret', type: 'secret', env: 'RAZORPAY_WEBHOOK_SECRET' },
  { key: 'push.public_key', group: 'push', label: 'VAPID public key', type: 'text', env: 'VAPID_PUBLIC_KEY' },
  { key: 'push.private_key', group: 'push', label: 'VAPID private key', type: 'secret', env: 'VAPID_PRIVATE_KEY' },
  { key: 'push.subject', group: 'push', label: 'Contact (mailto: or https:)', type: 'text', env: 'VAPID_SUBJECT' },
  { key: 'ai.api_key', group: 'ai', label: 'Anthropic API key', type: 'secret', help: 'AI features stay hidden until a key is saved.' },
  { key: 'ai.model', group: 'ai', label: 'Model', type: 'select', options: AI_MODELS },
  { key: 'ai.monthly_limit', group: 'ai', label: 'AI requests per school per month', type: 'number', help: `0 turns AI off. Default ${DEFAULT_AI_LIMIT}.` },
];

const keyFrom = (config: Config) => Buffer.from(hkdfSync('sha256', config.SECRETS_KEY ?? config.JWT_SECRET, 'vidyaos', 'platform-settings', 32));

export function encrypt(config: Config, plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(config), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

/** Null when the value cannot be read (for example after the encryption key was changed). */
export function decrypt(config: Config, stored: string): string | null {
  try {
    const raw = Buffer.from(stored, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', keyFrom(config), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Saved values by key, decrypted. Needs platform scope. */
export async function savedValues(tx: Tx, config: Config) {
  const rows = await tx<{ key: string; value: string }[]>`select key, value from platform_settings`;
  const out = new Map<string, string>();
  for (const r of rows) {
    const field = FIELDS.find((f) => f.key === r.key);
    if (!field) continue;
    const value = field.type === 'secret' ? decrypt(config, r.value) : r.value;
    if (value !== null) out.set(r.key, value);
  }
  return out;
}

export interface Runtime extends Config {
  AI_API_KEY?: string;
  AI_MODEL: string;
  AI_MONTHLY_LIMIT: number;
}

/**
 * The configuration to use right now. Call it before opening a tenant transaction
 * (it takes its own database connection).
 */
export async function runtimeConfig(db: Db, config: Config): Promise<Runtime> {
  const saved = await db.system((tx) => savedValues(tx, config));
  const merged: any = { ...config };
  for (const f of FIELDS) if (f.env && saved.has(f.key)) merged[f.env] = saved.get(f.key);
  merged.AI_API_KEY = saved.get('ai.api_key');
  merged.AI_MODEL = saved.get('ai.model') ?? AI_MODELS[0].value;
  merged.AI_MONTHLY_LIMIT = Number(saved.get('ai.monthly_limit') ?? DEFAULT_AI_LIMIT);
  return merged as Runtime;
}

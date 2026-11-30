import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { Config } from '../../config.js';
import type { Db, Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { platformSettings } from '../../db/schema.js';

/**
 * Keys of outside services, editable by the platform admin. A saved value takes priority
 * over the server environment; secrets are encrypted at rest and never sent back.
 * The list of services and their fields is in fields.ts.
 */
import { AI_MODELS, DEFAULT_AI_LIMIT, FIELDS } from './fields.js';

export * from './fields.js';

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
  const rows = await orm(tx).select({ key: platformSettings.key, value: platformSettings.value }).from(platformSettings);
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
  /** Every saved value by field key (secrets decrypted). */
  keys: Record<string, string | undefined>;
  AI_PROVIDER: string;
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
  const merged: any = { ...config, keys: Object.fromEntries(saved) };
  for (const f of FIELDS) if (f.env && saved.has(f.key)) merged[f.env] = saved.get(f.key);
  const provider = saved.get('ai.provider') ?? 'anthropic';
  merged.AI_PROVIDER = provider;
  merged.AI_API_KEY = saved.get(provider === 'anthropic' ? 'ai.api_key' : `ai.${provider}_key`);
  merged.AI_MODEL = provider === 'anthropic' ? saved.get('ai.model') ?? AI_MODELS[0]!.value : saved.get(`ai.${provider}_model`) ?? '';
  merged.AI_MONTHLY_LIMIT = Number(saved.get('ai.monthly_limit') ?? DEFAULT_AI_LIMIT);
  return merged as Runtime;
}

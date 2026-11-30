import type { Config } from '../../config.js';
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { schools, settings } from '../../db/schema.js';
import { logoBytes, logoRow } from './branding.js';

/**
 * A school's own web address under the platform's domain (BASE_DOMAIN). It only
 * decides which school's name and logo the sign-in page shows and which account
 * is picked; it is not a security boundary.
 */
export const SUBDOMAIN_RE = /^[a-z0-9]([a-z0-9-]{1,28}[a-z0-9])$/;

// Names the platform uses, or that would let a school pose as the platform.
export const RESERVED = new Set([
  'www', 'app', 'api', 'admin', 'administrator', 'platform', 'login', 'signin', 'register', 'signup', 'home', 'mail', 'email', 'smtp', 'ftp',
  'static', 'assets', 'cdn', 'img', 'images', 'files', 'docs', 'help', 'support', 'status', 'billing', 'pay', 'payment', 'payments', 'secure',
  'account', 'accounts', 'dashboard', 'dev', 'test', 'demo', 'staging', 'blog', 'ns1', 'ns2', 'vidyaos', 'ethersoftex', 'official', 'root',
]);

export const usable = (name: string) => SUBDOMAIN_RE.test(name) && !RESERVED.has(name) && !name.includes('--');

/** The school label in a Host header, or null for the platform's own addresses. */
export function labelOf(host: string | undefined, baseDomain: string | undefined) {
  if (!host || !baseDomain) return null;
  const name = host.toLowerCase().replace(/:\d+$/, '');
  const suffix = `.${baseDomain.toLowerCase()}`;
  if (!name.endsWith(suffix)) return null;
  const label = name.slice(0, -suffix.length);
  return usable(label) ? label : null;
}

export async function schoolByHost(db: Db, config: Config, host: string | undefined) {
  const label = labelOf(host, config.BASE_DOMAIN);
  if (!label) return null;
  const found = await db.system(async (tx) => {
    const q = orm(tx);
    const colour = q.select({ value: sql`${settings.value} #>> '{}'` }).from(settings)
      .where(and(eq(settings.schoolId, schools.id), eq(settings.key, 'branding.primary_color')));
    const [row] = await q.select({ id: schools.id, name: schools.name, brandColor: sql<string | null>`${colour}` }).from(schools)
      .where(and(eq(schools.subdomain, label), eq(schools.status, 'active')));
    return row ? { row, logo: await logoRow(tx, row.id) } : null;
  });
  if (!found) return null;
  const data = await logoBytes(db, config, found.logo);
  return { ...found.row, logo: data ? `data:${found.logo!.mime};base64,${data.toString('base64')}` : null, subdomain: label };
}

/** The address a school's people use, built like the platform's public address. */
export function addressOf(config: Config, subdomain: string) {
  if (!config.BASE_DOMAIN) return null;
  const main = new URL(config.PUBLIC_APP_URL);
  return `${main.protocol}//${subdomain}.${config.BASE_DOMAIN}${main.port ? `:${main.port}` : ''}`;
}

/** A first suggestion from the school's name: its initials and city. */
export function suggest(name: string, city: string | null) {
  const words = name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const place = (city ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const base = words.length > 2 ? words.map((w) => w[0]).join('') : words.join('');
  const candidate = [base.slice(0, 18), place.slice(0, 10)].filter(Boolean).join('-').replace(/^-+|-+$/g, '');
  return usable(candidate) ? candidate : '';
}

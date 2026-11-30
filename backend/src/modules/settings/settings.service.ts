import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { badRequest } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { settings } from '../../db/schema.js';
import { SETTINGS, SETTINGS_BY_KEY, type SettingKey, type SettingValue } from './registry.js';

/** Reads one setting for the current school (falls back to the registry default). */
export async function getSetting<K extends SettingKey>(tx: Tx, schoolId: string, key: K): Promise<SettingValue<K>> {
  const [row] = await orm(tx).select({ value: settings.value }).from(settings).where(and(eq(settings.schoolId, schoolId), eq(settings.key, key)));
  const d = SETTINGS_BY_KEY.get(key)!;
  if (!row) return d.default as SettingValue<K>;
  const parsed = d.schema.safeParse(row.value);
  return (parsed.success ? parsed.data : d.default) as SettingValue<K>;
}

/** Reads many settings in one query. */
export async function getSettings<K extends SettingKey>(tx: Tx, schoolId: string, keys: K[]) {
  const rows = await orm(tx).select({ key: settings.key, value: settings.value }).from(settings)
    .where(and(eq(settings.schoolId, schoolId), inArray(settings.key, keys as string[])));
  const stored = new Map(rows.map((r) => [r.key, r.value]));
  const out = {} as { [P in K]: SettingValue<P> };
  for (const key of keys) {
    const d = SETTINGS_BY_KEY.get(key)!;
    const parsed = stored.has(key) ? d.schema.safeParse(stored.get(key)) : null;
    (out as any)[key] = parsed?.success ? parsed.data : d.default;
  }
  return out;
}

/** All settings with definitions — powers the generated Settings screen. */
export async function listSettings(tx: Tx, schoolId: string) {
  const rows = await orm(tx).select({ key: settings.key, value: settings.value, updatedAt: settings.updatedAt }).from(settings).where(eq(settings.schoolId, schoolId));
  const stored = new Map(rows.map((r) => [r.key, r]));
  return SETTINGS.map((d) => {
    const row = stored.get(d.key);
    return {
      key: d.key,
      group: d.group,
      label: d.label,
      help: d.help,
      input: d.input,
      options: 'options' in d ? d.options : undefined,
      default: d.default,
      value: row ? row.value : d.default,
      isDefault: !row,
      updatedAt: row?.updatedAt ?? null,
    };
  });
}

/** Validates and saves several settings. Unknown keys and invalid values are rejected. */
export async function saveSettings(tx: Tx, schoolId: string, userId: string, values: Record<string, unknown>) {
  const errors: Record<string, string> = {};
  const valid: [string, unknown][] = [];
  for (const [key, value] of Object.entries(values)) {
    const d = SETTINGS_BY_KEY.get(key);
    if (!d) { errors[key] = 'Unknown setting'; continue; }
    const parsed = d.schema.safeParse(value);
    if (!parsed.success) { errors[key] = parsed.error.issues[0]?.message ?? 'Invalid value'; continue; }
    valid.push([key, parsed.data]);
  }
  if (Object.keys(errors).length) throw badRequest('Some settings are invalid.', { fields: errors });
  for (const [key, value] of valid) {
    await orm(tx).insert(settings).values({ schoolId, key, value, updatedBy: userId })
      .onConflictDoUpdate({ target: [settings.schoolId, settings.key], set: { value, updatedBy: userId, updatedAt: sql`now()` } });
  }
  return valid.map(([k]) => k);
}

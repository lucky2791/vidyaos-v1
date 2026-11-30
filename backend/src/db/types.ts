import { customType } from 'drizzle-orm/pg-core';
import postgres from 'postgres';

/**
 * Column types where Drizzle's own would behave differently from the rest of the
 * app. Reading is left to the `postgres` library (see core/db.ts), so values look
 * the same whether they come from Drizzle or from SQL.
 */

// Only builds parameters; it never connects.
const marker = postgres({ max: 1 });

/**
 * A value for a json column, encoded once by the `postgres` library. Also for
 * JSON inside sql`` pieces: sql`... ${asJson(value)}`.
 */
export const asJson = (value: unknown) => marker.json(value as any);

/** Keys are read back in camelCase like every column name. */
export const jsonb = customType<{ data: any; driverData: any }>({
  dataType: () => 'jsonb',
  toDriver: (value) => asJson(value),
});

/** A number, not the string Drizzle would give. */
export const numeric = customType<{ data: number; driverData: number }>({
  dataType: () => 'numeric',
});

export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

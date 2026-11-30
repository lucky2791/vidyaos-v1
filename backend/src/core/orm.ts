import type { SQL } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { Tx } from './db.js';

/**
 * Drizzle on top of a transaction opened by db.tenant / db.system, so row-level
 * security applies to it:
 *
 *   db.tenant(ctx, (tx) => orm(tx).select().from(students))
 *
 * Drizzle changes the date and JSON handling of the client it is given. It gets a
 * stand-in here, so it cannot change them for the real connection.
 *
 * In sql`` pieces, pass a list as `sql.param(ids)` (a bare array is spread into
 * several parameters) and JSON as `asJson(value)` from db/types.ts.
 */
export type Orm = PostgresJsDatabase;

const bound = new WeakMap<object, Orm>();

/** The database's error code, whether the error is Drizzle's wrapper or the database's own. */
export const pgCode = (e: unknown): string | undefined => (e as any)?.cause?.code ?? (e as any)?.code;

/**
 * Runs a query written in SQL, for reports the query builder cannot express well.
 * Column names come back in camelCase, as everywhere.
 */
export const report = <T>(tx: Tx, query: SQL) => orm(tx).execute(query) as unknown as Promise<T[]>;

export function orm(tx: Tx): Orm {
  let q = bound.get(tx);
  if (!q) {
    const client = {
      options: { parsers: {}, serializers: {} },
      // prepare: true keeps parameters typed and statements cached, as with tx`` queries.
      unsafe: (text: string, params: any[]) => (tx as any).unsafe(text, params, { prepare: true }),
    };
    q = drizzle(client as any);
    bound.set(tx, q);
  }
  return q;
}

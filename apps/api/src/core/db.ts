import postgres from 'postgres';

/**
 * Database access. We use plain SQL through `postgres` tagged templates: every
 * value is sent as a bound parameter, and column names come back in camelCase.
 *
 *   db.tenant(ctx, (tx) => tx`select * from students`)   → RLS limits rows to ctx.schoolId
 *   db.system((tx) => ...)                               → platform work (login lookup, worker)
 */
export type Tx = postgres.TransactionSql<Record<string, never>>;
export type Sql = postgres.Sql<Record<string, never>>;

export interface TenantContext {
  schoolId: string | null;
  userId: string | null;
}

export function createSql(url: string, max = 10): Sql {
  return postgres(url, {
    max,
    idle_timeout: 30,
    transform: postgres.camel,
    onnotice: () => {},
    types: {
      // int8 (counts, paise) → JS number. Safe: paise stay far below 2^53.
      bigint: { to: 20, from: [20], serialize: (v: number) => String(v), parse: (v: string) => Number(v) },
      // date → 'YYYY-MM-DD' string, so dates never shift with the server time zone.
      date: { to: 1082, from: [1082], serialize: (v: string) => v, parse: (v: string) => v },
      // numeric → number (we only use numeric for computed percentages).
      numeric: { to: 1700, from: [1700], serialize: (v: number) => String(v), parse: (v: string) => Number(v) },
    } as any,
  }) as unknown as Sql;
}

export class Db {
  constructor(readonly sql: Sql) {}

  /** Runs fn in a transaction scoped to one school (RLS) and one user. */
  tenant<T>(ctx: TenantContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.sql.begin(async (tx) => {
      await tx`select set_config('app.school_id', ${ctx.schoolId ?? ''}, true),
                      set_config('app.user_id', ${ctx.userId ?? ''}, true)`;
      return fn(tx as unknown as Tx);
    }) as Promise<T>;
  }

  /** Runs fn with platform scope — only for server-controlled code paths. */
  system<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.sql.begin(async (tx) => {
      await tx`select set_config('app.platform', 'on', true)`;
      return fn(tx as unknown as Tx);
    }) as Promise<T>;
  }

  close() {
    return this.sql.end({ timeout: 5 });
  }
}

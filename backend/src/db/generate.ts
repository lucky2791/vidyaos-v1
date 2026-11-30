import postgres from 'postgres';

/**
 * Writes the Drizzle table definitions from a migrated database. The SQL
 * migrations stay the source of truth (they carry the row-level security and
 * the same-school foreign keys); this only describes columns, for queries.
 */
const TYPES: Record<string, { code: string; from: 'core' | 'own' }> = {
  uuid: { code: 'uuid()', from: 'core' },
  text: { code: 'text()', from: 'core' },
  timestamptz: { code: 'timestamp({ withTimezone: true })', from: 'core' },
  date: { code: "date({ mode: 'string' })", from: 'core' },
  time: { code: 'time()', from: 'core' },
  int2: { code: 'smallint()', from: 'core' },
  int4: { code: 'integer()', from: 'core' },
  int8: { code: "bigint({ mode: 'number' })", from: 'core' },
  float4: { code: 'real()', from: 'core' },
  float8: { code: 'doublePrecision()', from: 'core' },
  bool: { code: 'boolean()', from: 'core' },
  _text: { code: 'text().array()', from: 'core' },
  _uuid: { code: 'uuid().array()', from: 'core' },
  _int4: { code: 'integer().array()', from: 'core' },
  jsonb: { code: 'jsonb()', from: 'own' },
  numeric: { code: 'numeric()', from: 'own' },
  bytea: { code: 'bytea()', from: 'own' },
};

export async function schemaSource(url: string): Promise<string> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const columns = await sql<{ table: string; column: string; type: string; nullable: boolean; hasDefault: boolean }[]>`
      select c.table_name as "table", c.column_name as "column", c.udt_name as type,
             c.is_nullable = 'YES' as nullable,
             (c.column_default is not null or c.is_identity = 'YES' or c.is_generated = 'ALWAYS') as "hasDefault"
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
      where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.table_name <> 'schema_migrations'
      order by c.table_name, c.ordinal_position`;

    const core = new Set<string>(['pgTable']);
    const own = new Set<string>();
    let usesSql = false;
    const tables = new Map<string, string[]>();
    for (const c of columns) {
      const type = TYPES[c.type];
      if (!type) throw new Error(`No Drizzle type for ${c.table}.${c.column} (${c.type}). Add it to src/db/generate.ts.`);
      (type.from === 'core' ? core : own).add(type.code.slice(0, type.code.indexOf('(')));
      // Drizzle needs the database name only when it differs from the property name.
      const key = postgres.toCamel(c.column);
      const open = type.code.indexOf('(') + 1;
      const args = type.code.slice(open, type.code.indexOf(')', open));
      let code = key === c.column
        ? type.code
        : `${type.code.slice(0, open)}'${c.column}'${args ? `, ${args}` : ''}${type.code.slice(open + args.length)}`;
      if (!c.nullable) code += '.notNull()';
      // Only tells TypeScript the column may be left out of an insert; the database supplies the value.
      if (c.hasDefault) { code += '.default(sql``)'; usesSql = true; }
      const lines = tables.get(c.table) ?? [];
      lines.push(`  ${key}: ${code},`);
      tables.set(c.table, lines);
    }

    return [
      '// Generated from the database by `npm run db:schema`. Do not edit by hand.',
      usesSql ? "import { sql } from 'drizzle-orm';" : null,
      `import { ${[...core].sort().join(', ')} } from 'drizzle-orm/pg-core';`,
      own.size ? `import { ${[...own].sort().join(', ')} } from './types.js';` : null,
      '',
      ...[...tables].map(([name, lines]) => `export const ${postgres.toCamel(name)} = pgTable('${name}', {\n${lines.join('\n')}\n});\n`),
    ].filter((l) => l !== null).join('\n');
  } finally {
    await sql.end();
  }
}

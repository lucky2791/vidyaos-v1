/**
 * Lists rows that point at another school's rows. Reads only. Run it before
 * migration 016 on a database with real data: npm run db:check-tenants
 */
import postgres from 'postgres';
import { loadConfig } from '../config.js';

const sql = postgres(loadConfig().DATABASE_URL, { max: 1 });
try {
  await sql.begin('read only', async (tx) => {
    const references = await tx<{ child: string; col: string; parent: string }[]>`
      with tenant as (select table_name from information_schema.columns where table_schema = 'public' and column_name = 'school_id')
      select co.conrelid::regclass::text as child, a.attname as col, co.confrelid::regclass::text as parent
      from pg_constraint co join pg_attribute a on a.attrelid = co.conrelid and a.attnum = co.conkey[1]
      where co.contype = 'f' and array_length(co.conkey, 1) = 1 and a.attname <> 'school_id'
        and co.conrelid::regclass::text in (select table_name from tenant) and co.confrelid::regclass::text in (select table_name from tenant)
        and not (co.conrelid::regclass::text = 'audit_log' and a.attname = 'user_id')
      order by 1, 2`;
    let bad = 0;
    for (const r of references) {
      const [{ n }] = await tx<{ n: string }[]>`select count(*) as n from ${tx(r.child)} c join ${tx(r.parent)} p on p.id = c.${tx(r.col)}
        where c.school_id is not null and p.school_id is distinct from c.school_id`;
      if (Number(n)) { bad += Number(n); console.log(`${r.child}.${r.col} -> ${r.parent}: ${n} row(s) of another school`); }
    }
    console.log(bad ? `${bad} row(s) cross schools. Correct them before migrating.` : `Checked ${references.length} references: no row crosses schools.`);
    process.exitCode = bad ? 1 : 0;
  });
} finally {
  await sql.end();
}

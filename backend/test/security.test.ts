/**
 * Walks every operation in the API description, so a new route is covered as soon as it exists:
 * none may answer without a token (unless listed as public), and one school's administrator
 * using another school's ids must change nothing there.
 */
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { orm } from '../src/core/orm.js';
import { migrate } from '../src/scripts/migrate.js';
import { seed } from '../src/scripts/seed.js';
import { call, closeApp, config, getApp, login, ownerDb } from './helpers.js';

const owner = ownerDb();
afterAll(async () => {
  await owner.close();
  await closeApp();
  // School B really did things above (renamed itself, added records): give later files the seeded data again.
  await migrate(config.DATABASE_URL, config.APP_DB_PASSWORD, { reset: true, log: false });
  await seed(config.DATABASE_URL, { log: false });
}, 120_000);

const PUBLIC = /^\/api\/(auth\/(two-step|password\/|login|otp\/|refresh|logout)|payments\/webhook\/|public\/)/;

interface Op { method: string; path: string; open: boolean; body?: any; query: any[] }

async function operations(): Promise<Op[]> {
  const spec = (await getApp()).swagger() as any;
  return Object.entries<any>(spec.paths).flatMap(([path, item]) => Object.entries<any>(item)
    .filter(([m]) => ['get', 'post', 'put', 'patch', 'delete'].includes(m))
    .map(([method, op]) => ({
      method: method.toUpperCase(), path: path.startsWith('/api') ? path : `/api${path}`,
      open: Array.isArray(op.security) && !op.security.length,
      body: op.requestBody?.content?.['application/json']?.schema,
      query: (op.parameters ?? []).filter((p: any) => p.in === 'query'),
    })));
}

describe('every operation in the API', () => {
  it('needs a token, except the listed public ones', async () => {
    const ops = await operations();
    expect(ops.length).toBeGreaterThan(200);
    expect(ops.filter((o) => o.open && !PUBLIC.test(o.path)).map((o) => `${o.method} ${o.path}`)).toEqual([]);
    const answered: string[] = [];
    for (const o of ops.filter((x) => !x.open)) {
      const r = await call(null, o.method, o.path.replace(/\{\w+\}/g, '11111111-1111-4111-8111-111111111111'), o.body ? {} : undefined);
      if (r.status !== 401) answered.push(`${r.status} ${o.method} ${o.path}`);
    }
    expect(answered).toEqual([]);
  });

  it('changes nothing in one school when another school\'s administrator sends its ids', async () => {
    const rows = <T = any>(q: ReturnType<typeof sql>) => owner.system((tx) => orm(tx).execute(q)) as unknown as Promise<T[]>;
    const school = (await rows<{ id: string }>(sql`select id from schools where code = 'KVP-VNS'`))[0]!.id;
    const first = async (table: string) => (await rows<{ id: string }>(sql`select id from ${sql.identifier(table)} where school_id = ${school} order by id limit 1`))[0]?.id ?? '22222222-2222-4222-8222-222222222222';
    const ids: Record<string, string> = {};
    for (const [name, table] of Object.entries({ student: 'students', section: 'sections', class: 'classes', invoice: 'invoices', payment: 'payments', exam: 'exams', paper: 'exam_papers', circular: 'circulars', user: 'users', role: 'roles', head: 'fee_heads', year: 'academic_years', holiday: 'holidays', route: 'bus_routes', homework: 'homework', leave: 'leave_requests', guardian: 'guardians', period: 'timetable_periods' })) ids[name] = await first(table);

    const byPath: [RegExp, string][] = [
      [/^\/(students|fees\/students|teacher\/students|messages\/students|attendance\/students|parent\/children|transport\/riders)/, 'student'], [/^\/classes/, 'class'],
      [/^\/(sections|timetable\/sections)/, 'section'], [/^\/fees\/invoices/, 'invoice'], [/^\/fees\/payments/, 'payment'], [/^\/fees\/heads/, 'head'], [/^\/exams\/papers/, 'paper'],
      [/^\/(exams|teacher\/exams)/, 'exam'], [/^\/circulars/, 'circular'], [/^\/users/, 'user'], [/^\/roles/, 'role'], [/^\/academic-years/, 'year'], [/^\/holidays/, 'holiday'],
      [/^\/(transport\/routes|driver\/trips)/, 'route'], [/^\/homework/, 'homework'], [/leaves/, 'leave'],
    ];
    const byName: Record<string, unknown> = {
      studentId: ids.student, studentIds: [ids.student], sectionId: ids.section, sectionIds: [ids.section], fromSectionId: ids.section, toSectionId: ids.section,
      classId: ids.class, classIds: [ids.class], invoiceId: ids.invoice, invoiceIds: [ids.invoice], feeHeadId: ids.head, userId: ids.user, teacherId: ids.user,
      classTeacherId: ids.user, driverId: ids.user, roleId: ids.role, routeId: ids.route, periodId: ids.period, guardianId: ids.guardian, examId: ids.exam,
    };
    // A value that satisfies the schema, with school A's ids wherever an id is asked.
    const make = (s: any, name = ''): any => {
      if (name in byName && s?.type !== 'array') return byName[name];
      if (!s) return undefined;
      if (s.anyOf || s.oneOf) return make((s.anyOf ?? s.oneOf).find((x: any) => x.type !== 'null'), name);
      if (s.enum) return s.enum[0];
      if (s.const !== undefined) return s.const;
      if (s.type === 'object') return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, make(v, k)]));
      if (s.type === 'array') return byName[name] ?? [make(s.items, name.replace(/s$/, ''))];
      if (s.type === 'boolean') return true;
      if (s.type === 'integer' || s.type === 'number') return Math.max((s.minimum ?? s.exclusiveMinimum ?? 0) + 1, 1);
      if (s.format === 'uuid') return ids.student;
      if (/email/i.test(name)) return 'audit@example.com';
      if (/date|from$|to$|On$/i.test(name)) return '2026-11-30';
      if (/phone/i.test(name)) return '9812345678';
      if (/At$/.test(name)) return '09:00';
      return 'Audit probe'.padEnd(s.minLength ?? 3, 'x').slice(0, s.maxLength ?? 60);
    };

    const tables = (await rows<{ name: string }>(sql`select table_name as name from information_schema.columns where table_schema = 'public' and column_name = 'school_id'
      and table_name not in ('audit_log', 'outbox', 'notifications')`)).map((t) => t.name);
    const snapshot = async () => {
      const out: Record<string, string> = {};
      for (const t of tables) out[t] = (await rows<{ v: string }>(sql`select count(*) || ':' || coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as v from ${sql.identifier(t)} x where school_id = ${school}`))[0]!.v;
      out.school = (await rows<{ v: string }>(sql`select md5(s::text) as v from schools s where id = ${school}`))[0]!.v;
      return out;
    };

    const before = await snapshot();
    const other = await login('admin@gvc.school');
    const serverErrors: string[] = [];
    for (const o of (await operations()).filter((x) => !x.open && !/\/(auth|public|platform)\//.test(x.path) && !x.path.includes('data-export'))) {
      const kind = byPath.find(([re]) => re.test(o.path.slice(4)))?.[1];
      const path = o.path.replace(/\{(\w+)\}/g, (_, n) => String(byName[n] ?? (kind ? ids[kind] : '22222222-2222-4222-8222-222222222222')));
      const query = o.query.filter((p) => p.required || /Id$/.test(p.name)).map((p) => `${p.name}=${encodeURIComponent(String(byName[p.name] ?? make(p.schema, p.name)))}`);
      const r = await call(other, o.method, path + (query.length ? `?${query.join('&')}` : ''), o.body ? make(o.body) : undefined);
      // 503 means "not set up" (AI, push), which is an answer and not a fault.
      if (r.status >= 500 && r.status !== 503) serverErrors.push(`${r.status} ${o.method} ${o.path}`);
    }
    expect(serverErrors).toEqual([]);
    expect(await snapshot()).toEqual(before);
  }, 60_000);
});

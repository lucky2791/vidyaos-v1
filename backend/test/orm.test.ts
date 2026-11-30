import { readFile } from 'node:fs/promises';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { orm } from '../src/core/orm.js';
import { schemaSource } from '../src/db/generate.js';
import { auditLog, exams, gradingSchemes, holidays, plans, schools, students } from '../src/db/schema.js';
import { config, ownerDb } from './helpers.js';
import { Db, createSql } from '../src/core/db.js';

const app = new Db(createSql(config.DATABASE_URL_APP, 3));
const owner = ownerDb();
afterAll(async () => {
  await app.close();
  await owner.close();
});

const school = async (code: string) => (await owner.system((tx) => orm(tx).select({ id: schools.id }).from(schools).where(eq(schools.code, code))))[0]!.id;
const rollback = new Error('rollback');
/** Runs fn and undoes everything it wrote. */
const discard = async (run: () => Promise<unknown>) => { await expect(run()).rejects.toBe(rollback); };

describe('Drizzle on our transactions', () => {
  it('has table definitions that match the database', async () => {
    const written = await readFile(new URL('../src/db/schema.ts', import.meta.url), 'utf8');
    // Run `npm run db:schema` after adding a migration.
    expect(written.replace(/\r\n/g, '\n')).toBe(await schemaSource(config.DATABASE_URL));
  });

  it('reads the same values as SQL does', async () => {
    await owner.system(async (tx) => {
      const viaSql = await tx`select * from students order by id limit 20`;
      expect(await orm(tx).select().from(students).orderBy(students.id).limit(20)).toEqual([...viaSql]);
      const plain = await tx`select * from plans order by key`;
      expect(await orm(tx).select().from(plans).orderBy(plans.key)).toEqual([...plain]);
      const schemes = await tx`select * from grading_schemes order by school_id`;
      expect(await orm(tx).select().from(gradingSchemes).orderBy(gradingSchemes.schoolId)).toEqual([...schemes]);
      const raw = await orm(tx).execute(sql`select count(*) as n, max(created_at) as latest, max(dob) as youngest from students`);
      expect(typeof raw[0]!.n).toBe('number');
      expect(raw[0]!.latest).toBeInstanceOf(Date);
      expect(typeof raw[0]!.youngest).toBe('string');
    });
  });

  it('writes JSON, lists and dates once, not twice-encoded', async () => {
    const schoolId = await school('KVP-VNS');
    await discard(() => owner.system(async (tx) => {
      const q = orm(tx);
      const meta = { rows: [1, 2], note: 'x "quoted"', nested: { deepValue: true } };
      const [a] = await q.insert(auditLog).values({ schoolId, action: 'orm.test', entity: 'test', meta }).returning();
      expect(a!.meta).toEqual(meta);
      expect(a!.createdAt).toBeInstanceOf(Date);
      const [kind] = await tx`select jsonb_typeof(meta) as kind from audit_log where action = 'orm.test'`;
      expect(kind!.kind).toBe('object');
      const found = await q.execute(sql`select id from schools where id = any(${sql.param([schoolId])})`);
      expect(found).toHaveLength(1);
      const [ids] = await q.execute(sql`select count(*) as n from audit_log where created_at > ${new Date(Date.now() - 60_000)}`);
      expect(ids!.n).toBeGreaterThan(0);
      throw rollback;
    }));
    // The real connection still reads dates as before.
    const [row] = await owner.system((tx) => tx`select created_at, starts_on from schools s join academic_years y on y.school_id = s.id limit 1`);
    expect(row!.createdAt).toBeInstanceOf(Date);
    expect(row!.startsOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('is bound by row-level security', async () => {
    const [kvp, gvc] = [await school('KVP-VNS'), await school('GVC-LKO')];
    expect(await app.tenant({ schoolId: null, userId: null }, (tx) => orm(tx).select().from(students))).toEqual([]);
    const own = await app.tenant({ schoolId: gvc, userId: null }, (tx) => orm(tx).select({ schoolId: students.schoolId }).from(students));
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((s) => s.schoolId === gvc)).toBe(true);
    await expect(app.tenant({ schoolId: gvc, userId: null }, (tx) => orm(tx).insert(holidays).values({ schoolId: kvp, date: '2030-01-01', name: 'Cross-tenant' }))).rejects.toThrow(/row-level security/);
    await expect(app.tenant({ schoolId: gvc, userId: null }, (tx) => orm(tx).select().from(exams))).resolves.toBeInstanceOf(Array);
  });

  it('passes database errors on as they are, without the values that were sent', async () => {
    const schoolId = await school('KVP-VNS');
    const twice = app.tenant({ schoolId, userId: null }, async (tx) => {
      const day = { schoolId, date: '2031-02-02', name: 'Secret name' };
      await orm(tx).insert(holidays).values(day);
      await orm(tx).insert(holidays).values(day);
    });
    const error: any = await twice.then(() => null, (e) => e);
    expect(error.code).toBe('23505');
    expect(error.message).not.toContain('Secret name');
  });
});

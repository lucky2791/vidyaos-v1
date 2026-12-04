import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { addDays, audit, daysBetween, offsetOf, pageQuery, todayIn } from '../../core/util.js';
import { getSettings } from '../settings/settings.service.js';
import { and, asc, count, desc, eq, gte, ilike, isNull, or, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { classes, libraryAuditScans, libraryAudits, libraryBooks, libraryCopies, libraryLoans, sections, students } from '../../db/schema.js';

const id = z.object({ id: z.string().uuid() });

/** Library rules. Fixed for now; a school-level setting can replace them later. */
export const LOAN_DAYS = 14;
export const LOAN_LIMIT = 3;
export const MAX_RENEWALS = 2;
const FINE_PER_DAY_PAISE = 200;
const FINE_CAP_PAISE = 10_000;

/** Fine for a loan due on `dueOn`, judged on `asOf` (the return day, or today while it is still out). */
export const fineFor = (dueOn: string, asOf: string) =>
  Math.min(FINE_CAP_PAISE, Math.max(0, daysBetween(dueOn, asOf)) * FINE_PER_DAY_PAISE);

const todayOf = async (tx: Tx, schoolId: string) => todayIn((await getSettings(tx, schoolId, ['school.timezone']))['school.timezone']);

export const bookBody = z.object({
  title: z.string().trim().min(1).max(200),
  author: z.string().trim().max(120).default(''),
  publisher: z.string().trim().max(120).default(''),
  category: z.string().trim().max(60).default(''),
  shelf: z.string().trim().max(20).default(''),
  isbn: z.string().trim().max(20).optional(),
  pricePaise: z.number().int().min(0).max(10_000_000).default(0),
  copies: z.number().int().min(1).max(50).default(1),
});

const loanColumns = {
  id: libraryLoans.id, issuedOn: libraryLoans.issuedOn, dueOn: libraryLoans.dueOn, returnedOn: libraryLoans.returnedOn,
  renewals: libraryLoans.renewals, finePaise: libraryLoans.finePaise, fineStatus: libraryLoans.fineStatus,
  title: libraryBooks.title, author: libraryBooks.author, accessionNo: libraryCopies.accessionNo,
};

type LoanRow = { dueOn: string; returnedOn: string | null; finePaise: number; fineStatus: string; renewals: number };

/** A loan as shown to people: the fine of a book still out is worked out for today. */
const shape = <T extends LoanRow>(l: T, today: string) => {
  const open = l.returnedOn === null;
  const overdueDays = open ? Math.max(0, daysBetween(l.dueOn, today)) : 0;
  return {
    ...l,
    overdueDays,
    finePaise: open ? fineFor(l.dueOn, today) : l.fineStatus === 'due' ? l.finePaise : 0,
    canRenew: open && overdueDays === 0 && l.renewals < MAX_RENEWALS,
  };
};

/** Library summary of one student. The caller must already have checked who may see this student. */
export async function studentLibrary(tx: Tx, schoolId: string, studentId: string) {
  const today = await todayOf(tx, schoolId);
  const rows = await orm(tx).select(loanColumns).from(libraryLoans)
    .innerJoin(libraryCopies, eq(libraryCopies.id, libraryLoans.copyId))
    .innerJoin(libraryBooks, eq(libraryBooks.id, libraryCopies.bookId))
    .where(eq(libraryLoans.studentId, studentId))
    .orderBy(desc(libraryLoans.issuedOn), asc(libraryLoans.id)).limit(200);
  const loans = rows.map((r) => shape(r, today));
  const out = loans.filter((l) => l.returnedOn === null);
  const yearStart = `${today.slice(0, 4)}-01-01`;
  return {
    limit: LOAN_LIMIT,
    out,
    history: loans.filter((l) => l.returnedOn !== null).slice(0, 10),
    readThisYear: loans.filter((l) => l.issuedOn >= yearStart).length,
    finesPaise: loans.reduce((sum, l) => sum + l.finePaise, 0),
  };
}

/** Extends an open loan by one loan period. The caller must already have checked who may renew it. */
export async function renewLoan(tx: Tx, schoolId: string, loanId: string) {
  const today = await todayOf(tx, schoolId);
  const q = orm(tx);
  const [l] = await q.select().from(libraryLoans).where(eq(libraryLoans.id, loanId)).for('update');
  if (!l || l.returnedOn) throw notFound('Loan');
  if (l.dueOn < today) throw conflict('This book is overdue. Return it to the library first.');
  if (l.renewals >= MAX_RENEWALS) throw conflict(`A book can be renewed ${MAX_RENEWALS} times.`);
  const [row] = await q.update(libraryLoans).set({ dueOn: addDays(l.dueOn, LOAN_DAYS), renewals: sql`${libraryLoans.renewals} + 1` })
    .where(eq(libraryLoans.id, loanId)).returning({ id: libraryLoans.id, dueOn: libraryLoans.dueOn });
  return row!;
}

export const libraryRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Library'];
  const manage = requirePerm('library.manage');

  app.get('/library/books', {
    preHandler: manage,
    schema: { tags, summary: 'Catalogue with copies in and out', querystring: pageQuery.extend({ q: z.string().trim().max(80).optional() }) },
  }, async (req) => withTenant(req, async (tx) => {
    const q = req.query;
    const like = q.q ? `%${q.q.replace(/[%_\\]/g, '\\$&')}%` : null;
    const where = like ? or(ilike(libraryBooks.title, like), ilike(libraryBooks.author, like), ilike(libraryBooks.isbn, like)) : undefined;
    const [found] = await orm(tx).select({ total: count() }).from(libraryBooks).where(where);
    const items = await orm(tx).select({
      id: libraryBooks.id, title: libraryBooks.title, author: libraryBooks.author, category: libraryBooks.category, shelf: libraryBooks.shelf, isbn: libraryBooks.isbn,
      copies: sql<number>`(select count(*)::int from library_copies c where c.book_id = library_books.id)`,
      available: sql<number>`(select count(*)::int from library_copies c where c.book_id = library_books.id and c.status = 'available')`,
    }).from(libraryBooks).where(where).orderBy(asc(libraryBooks.title), asc(libraryBooks.id)).limit(q.pageSize).offset(offsetOf(q));
    return { items, total: found!.total, page: q.page, pageSize: q.pageSize };
  }));

  app.post('/library/books', { preHandler: manage, schema: { tags, summary: 'Add a book with its copies', body: bookBody } }, async (req, reply) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const b = req.body;
    const row = await withTenant(req, async (tx) => {
      const q = orm(tx);
      // Numbers are handed out one school at a time so two librarians cannot get the same number.
      await q.execute(sql`select pg_advisory_xact_lock(hashtext(${'library:' + schoolId}))`);
      if (b.isbn) {
        const [dup] = await q.select({ id: libraryBooks.id }).from(libraryBooks).where(eq(libraryBooks.isbn, b.isbn));
        if (dup) throw conflict('This ISBN is already in the catalogue. Add copies to the existing book instead.');
      }
      const [last] = await q.select({ n: sql<number>`coalesce(max(substring(${libraryCopies.accessionNo} from '[0-9]+$')::int), 0)` }).from(libraryCopies);
      const [book] = await q.insert(libraryBooks).values({
        schoolId, title: b.title, author: b.author, publisher: b.publisher, category: b.category, shelf: b.shelf, isbn: b.isbn ?? null, pricePaise: b.pricePaise,
      }).returning();
      const accessionNos = Array.from({ length: b.copies }, (_, i) => `LIB-${String(last!.n + i + 1).padStart(5, '0')}`);
      await q.insert(libraryCopies).values(accessionNos.map((accessionNo) => ({ schoolId, bookId: book!.id, accessionNo })));
      await audit(tx, req, { schoolId, userId: a.userId, action: 'library.book_added', entity: 'library_book', entityId: book!.id, meta: { copies: b.copies } });
      return { id: book!.id, title: book!.title, accessionNos };
    });
    return reply.status(201).send(row);
  });

  app.get('/library/members/:id', { preHandler: manage, schema: { tags, summary: 'One student: books out, history, fines', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const [st] = await orm(tx).select({
        id: students.id, firstName: students.firstName, lastName: students.lastName, rollNo: students.rollNo,
        sectionLabel: sql<string>`${classes.name} || '-' || ${sections.name}`,
      }).from(students)
        .innerJoin(sections, eq(sections.id, students.sectionId))
        .innerJoin(classes, eq(classes.id, sections.classId))
        .where(eq(students.id, req.params.id));
      if (!st) throw notFound('Student');
      return { student: st, ...(await studentLibrary(tx, schoolOf(req), st.id)) };
    }));

  app.get('/library/overdue', { preHandler: manage, schema: { tags, summary: 'Books past their due date, with fines', querystring: pageQuery } },
    async (req) => withTenant(req, async (tx) => {
      const today = await todayOf(tx, schoolOf(req));
      const where = and(isNull(libraryLoans.returnedOn), sql`${libraryLoans.dueOn} < ${today}::date`);
      const [found] = await orm(tx).select({ total: count() }).from(libraryLoans).where(where);
      const rows = await orm(tx).select({
        ...loanColumns, studentId: students.id, firstName: students.firstName, lastName: students.lastName,
        sectionLabel: sql<string>`${classes.name} || '-' || ${sections.name}`,
      }).from(libraryLoans)
        .innerJoin(libraryCopies, eq(libraryCopies.id, libraryLoans.copyId))
        .innerJoin(libraryBooks, eq(libraryBooks.id, libraryCopies.bookId))
        .innerJoin(students, eq(students.id, libraryLoans.studentId))
        .innerJoin(sections, eq(sections.id, students.sectionId))
        .innerJoin(classes, eq(classes.id, sections.classId))
        .where(where).orderBy(asc(libraryLoans.dueOn), asc(libraryLoans.id)).limit(req.query.pageSize).offset(offsetOf(req.query));
      const items = rows.map((r) => shape(r, today));
      const [sum] = await orm(tx).select({ dues: sql<number>`coalesce(sum(least(${FINE_CAP_PAISE}, (${today}::date - ${libraryLoans.dueOn}) * ${FINE_PER_DAY_PAISE})), 0)::bigint` })
        .from(libraryLoans).where(where);
      return { items, total: found!.total, page: req.query.page, pageSize: req.query.pageSize, finesPaise: Number(sum!.dues) };
    }));

  app.post('/library/loans', {
    preHandler: manage,
    schema: { tags, summary: 'Issue a copy to a student', body: z.object({ studentId: z.string().uuid(), accessionNo: z.string().trim().min(1).max(30) }) },
  }, async (req, reply) => {
    const a = authOf(req);
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const today = await todayOf(tx, schoolId);
      const q = orm(tx);
      // Lock the student so two desks cannot push a student past the limit together.
      const [st] = await q.select({ id: students.id }).from(students).where(eq(students.id, req.body.studentId)).for('update');
      if (!st) throw notFound('Student');
      const [copy] = await q.select({ id: libraryCopies.id, status: libraryCopies.status, title: libraryBooks.title }).from(libraryCopies)
        .innerJoin(libraryBooks, eq(libraryBooks.id, libraryCopies.bookId))
        .where(eq(libraryCopies.accessionNo, req.body.accessionNo.toUpperCase())).for('update', { of: libraryCopies });
      if (!copy) throw notFound('Book copy');
      if (copy.status !== 'available') throw conflict(copy.status === 'issued' ? 'This copy is already issued.' : 'This copy is marked lost.');
      const [open] = await q.select({ n: count() }).from(libraryLoans).where(and(eq(libraryLoans.studentId, st.id), isNull(libraryLoans.returnedOn)));
      if (open!.n >= LOAN_LIMIT) throw conflict(`A student can borrow at most ${LOAN_LIMIT} books at a time.`);
      const [late] = await q.select({ n: count() }).from(libraryLoans).where(and(
        eq(libraryLoans.studentId, st.id), isNull(libraryLoans.returnedOn), sql`${libraryLoans.dueOn} < ${today}::date`));
      if (late!.n > 0) throw conflict('This student has an overdue book. It must be returned first.');
      const [loan] = await q.insert(libraryLoans).values({
        schoolId, copyId: copy.id, studentId: st.id, issuedOn: today, dueOn: addDays(today, LOAN_DAYS), issuedBy: a.userId,
      }).returning({ id: libraryLoans.id, dueOn: libraryLoans.dueOn });
      await q.update(libraryCopies).set({ status: 'issued' }).where(eq(libraryCopies.id, copy.id));
      await audit(tx, req, { schoolId, userId: a.userId, action: 'library.issued', entity: 'library_loan', entityId: loan!.id });
      return { ...loan!, title: copy.title };
    });
    return reply.status(201).send(row);
  });

  app.post('/library/loans/:id/return', { preHandler: manage, schema: { tags, summary: 'Take a book back; works out the fine', params: id } },
    async (req) => withTenant(req, async (tx) => {
      const a = authOf(req);
      const schoolId = schoolOf(req);
      const today = await todayOf(tx, schoolId);
      const q = orm(tx);
      const [l] = await q.select().from(libraryLoans).where(eq(libraryLoans.id, req.params.id)).for('update');
      if (!l) throw notFound('Loan');
      if (l.returnedOn) throw conflict('This book was already returned.');
      const fine = fineFor(l.dueOn, today);
      await q.update(libraryLoans).set({ returnedOn: today, finePaise: fine, fineStatus: fine > 0 ? 'due' : 'none' }).where(eq(libraryLoans.id, l.id));
      await q.update(libraryCopies).set({ status: 'available' }).where(eq(libraryCopies.id, l.copyId));
      await audit(tx, req, { schoolId, userId: a.userId, action: 'library.returned', entity: 'library_loan', entityId: l.id, meta: { finePaise: fine } });
      return { id: l.id, finePaise: fine };
    }));

  app.post('/library/loans/:id/fine', {
    preHandler: manage,
    schema: { tags, summary: 'Mark a fine collected, or waive it', params: id, body: z.object({ action: z.enum(['collect', 'waive']) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const a = authOf(req);
    const status = req.body.action === 'collect' ? 'paid' : 'waived';
    const [row] = await orm(tx).update(libraryLoans).set({ fineStatus: status })
      .where(and(eq(libraryLoans.id, req.params.id), eq(libraryLoans.fineStatus, 'due'), gte(libraryLoans.finePaise, 1))).returning({ id: libraryLoans.id, finePaise: libraryLoans.finePaise });
    if (!row) {
      const [exists] = await orm(tx).select({ returnedOn: libraryLoans.returnedOn }).from(libraryLoans).where(eq(libraryLoans.id, req.params.id));
      if (!exists) throw notFound('Loan');
      throw badRequest(exists.returnedOn ? 'There is no fine to settle on this loan.' : 'Take the book back first; the fine is final once it is returned.');
    }
    await audit(tx, req, { schoolId: schoolOf(req), userId: a.userId, action: `library.fine_${status}`, entity: 'library_loan', entityId: row.id, meta: { finePaise: row.finePaise } });
    return { ok: true, status };
  }));

  // ── ISBN scan: find a book, or add more copies of one ──────────────────────
  app.get('/library/books/isbn/:isbn', {
    preHandler: manage, schema: { tags, summary: 'Look up a book by ISBN (scan)', params: z.object({ isbn: z.string().trim().min(5).max(20) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const isbn = req.params.isbn.replace(/[\s-]/g, '');
    const [b] = await orm(tx).select({
      id: libraryBooks.id, title: libraryBooks.title, author: libraryBooks.author, shelf: libraryBooks.shelf, isbn: libraryBooks.isbn,
      copies: sql<number>`(select count(*)::int from library_copies c where c.book_id = library_books.id)`,
    }).from(libraryBooks).where(sql`replace(replace(${libraryBooks.isbn}, '-', ''), ' ', '') = ${isbn}`).limit(1);
    return { book: b ?? null };
  }));

  app.post('/library/books/:id/copies', {
    preHandler: manage, schema: { tags, summary: 'Add copies of a book already in the catalogue', params: id, body: z.object({ copies: z.number().int().min(1).max(50).default(1) }) },
  }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const q = orm(tx);
      await q.execute(sql`select pg_advisory_xact_lock(hashtext(${'library:' + schoolId}))`);
      const [book] = await q.select({ id: libraryBooks.id, title: libraryBooks.title }).from(libraryBooks).where(eq(libraryBooks.id, req.params.id));
      if (!book) throw notFound('Book');
      const [last] = await q.select({ n: sql<number>`coalesce(max(substring(${libraryCopies.accessionNo} from '[0-9]+$')::int), 0)` }).from(libraryCopies);
      const accessionNos = Array.from({ length: req.body.copies }, (_, i) => `LIB-${String(last!.n + i + 1).padStart(5, '0')}`);
      await q.insert(libraryCopies).values(accessionNos.map((accessionNo) => ({ schoolId, bookId: book.id, accessionNo })));
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'library.copies_added', entity: 'library_book', entityId: book.id, meta: { copies: req.body.copies } });
      return { id: book.id, title: book.title, accessionNos };
    });
    return reply.status(201).send(row);
  });

  // ── Stock audit: scan the shelf, then see what is missing ──────────────────
  const auditView = async (tx: Tx, auditId: string) => {
    const q = orm(tx);
    const [a] = await q.select().from(libraryAudits).where(eq(libraryAudits.id, auditId));
    if (!a) throw notFound('Audit');
    const onShelf = sql`${libraryCopies.status} = 'available'`;
    const [t] = await q.select({
      shelf: sql<number>`count(*) filter (where ${onShelf})::int`,
      found: sql<number>`count(*) filter (where ${onShelf} and exists (select 1 from library_audit_scans s where s.audit_id = ${auditId} and s.copy_id = library_copies.id))::int`,
      issued: sql<number>`count(*) filter (where ${libraryCopies.status} = 'issued')::int`,
      lost: sql<number>`count(*) filter (where ${libraryCopies.status} = 'lost')::int`,
    }).from(libraryCopies);
    const missing = await q.select({ accessionNo: libraryCopies.accessionNo, title: libraryBooks.title, shelf: libraryBooks.shelf }).from(libraryCopies)
      .innerJoin(libraryBooks, eq(libraryBooks.id, libraryCopies.bookId))
      .where(and(eq(libraryCopies.status, 'available'), sql`not exists (select 1 from library_audit_scans s where s.audit_id = ${auditId} and s.copy_id = library_copies.id)`))
      .orderBy(asc(libraryCopies.accessionNo)).limit(200);
    return { id: a.id, status: a.status, startedOn: a.startedOn, closedOn: a.closedOn, onShelf: t!.shelf, found: t!.found, issued: t!.issued, lost: t!.lost, missingCount: t!.shelf - t!.found, missing };
  };

  app.get('/library/audits/current', { preHandler: manage, schema: { tags, summary: 'The audit in progress, with what is still unscanned' } },
    async (req) => withTenant(req, async (tx) => {
      const [a] = await orm(tx).select({ id: libraryAudits.id }).from(libraryAudits).where(eq(libraryAudits.status, 'open'));
      return { audit: a ? await auditView(tx, a.id) : null };
    }));

  app.post('/library/audits', { preHandler: manage, schema: { tags, summary: 'Start a stock audit' } }, async (req, reply) => {
    const schoolId = schoolOf(req);
    const row = await withTenant(req, async (tx) => {
      const [open] = await orm(tx).select({ id: libraryAudits.id }).from(libraryAudits).where(eq(libraryAudits.status, 'open'));
      if (open) throw conflict('A stock audit is already running. Finish it first.');
      const [a] = await orm(tx).insert(libraryAudits).values({ schoolId, startedOn: await todayOf(tx, schoolId), startedBy: authOf(req).userId }).returning({ id: libraryAudits.id });
      await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'library.audit_started', entity: 'library_audit', entityId: a!.id });
      return auditView(tx, a!.id);
    });
    return reply.status(201).send(row);
  });

  app.post('/library/audits/:id/scan', {
    preHandler: manage, schema: { tags, summary: 'Mark a copy as seen on the shelf', params: id, body: z.object({ accessionNo: z.string().trim().min(1).max(30) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const q = orm(tx);
    const [a] = await q.select({ status: libraryAudits.status }).from(libraryAudits).where(eq(libraryAudits.id, req.params.id));
    if (!a) throw notFound('Audit');
    if (a.status !== 'open') throw conflict('This audit is closed.');
    const [copy] = await q.select({ id: libraryCopies.id, status: libraryCopies.status, title: libraryBooks.title }).from(libraryCopies)
      .innerJoin(libraryBooks, eq(libraryBooks.id, libraryCopies.bookId)).where(eq(libraryCopies.accessionNo, req.body.accessionNo.toUpperCase()));
    if (!copy) throw notFound('Book copy');
    await q.insert(libraryAuditScans).values({ schoolId: schoolOf(req), auditId: req.params.id, copyId: copy.id }).onConflictDoNothing();
    // A copy that is out on loan but sits on the shelf is a record to fix; say so.
    return { accessionNo: req.body.accessionNo.toUpperCase(), title: copy.title, status: copy.status, warning: copy.status === 'issued' ? 'The records show this copy as issued.' : copy.status === 'lost' ? 'This copy is marked lost; it has been found.' : null };
  }));

  app.post('/library/audits/:id/close', {
    preHandler: manage, schema: { tags, summary: 'Finish the audit; optionally mark what is missing as lost', params: id, body: z.object({ markLost: z.boolean().default(false) }) },
  }, async (req) => withTenant(req, async (tx) => {
    const schoolId = schoolOf(req);
    const q = orm(tx);
    const [a] = await q.select({ status: libraryAudits.status }).from(libraryAudits).where(eq(libraryAudits.id, req.params.id)).for('update');
    if (!a) throw notFound('Audit');
    if (a.status !== 'open') throw conflict('This audit is already closed.');
    const view = await auditView(tx, req.params.id);
    if (req.body.markLost && view.missingCount > 0) {
      await q.update(libraryCopies).set({ status: 'lost' })
        .where(and(eq(libraryCopies.status, 'available'), sql`not exists (select 1 from library_audit_scans s where s.audit_id = ${req.params.id} and s.copy_id = library_copies.id)`));
    }
    // Copies seen in a scan that were marked lost are back on the shelf.
    await q.update(libraryCopies).set({ status: 'available' })
      .where(and(eq(libraryCopies.status, 'lost'), sql`exists (select 1 from library_audit_scans s where s.audit_id = ${req.params.id} and s.copy_id = library_copies.id)`));
    await q.update(libraryAudits).set({ status: 'closed', closedOn: await todayOf(tx, schoolId), missing: view.missingCount }).where(eq(libraryAudits.id, req.params.id));
    await audit(tx, req, { schoolId, userId: authOf(req).userId, action: 'library.audit_closed', entity: 'library_audit', entityId: req.params.id, meta: { missing: view.missingCount, markedLost: req.body.markLost } });
    return { id: req.params.id, missing: view.missingCount, markedLost: req.body.markLost ? view.missingCount : 0 };
  }));
};

/**
 * Printed school reports: attendance register, exam results, student strength and
 * staff attendance. All four answer in one shape (title, totals, tables), so one
 * screen can show any of them and one printer can draw the PDF and the CSV.
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { and, asc, between, eq, ne, sql } from 'drizzle-orm';
import { authOf, requirePerm, schoolOf, withTenant } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { badRequest, forbidden, notFound } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { buildPdf, letterhead, line, MUTED, table, colourOf } from '../../core/pdfdesign.js';
import { toCsv, todayIn } from '../../core/util.js';
import { attendance, classes, examMarks, examPapers, exams, holidays, roles, sections, staffAttendance, students, users } from '../../db/schema.js';
import { attendancePercent } from '../attendance/attendance.domain.js';
import { currentGrading } from '../exams/exams.routes.js';
import { gradeFor, percentOf, rulesFor, type Grading } from '../exams/grading.domain.js';
import { schoolHead, withLogo } from '../schools/branding.js';
import { getSettings } from '../settings/settings.service.js';
import { visibleSections } from '../students/students.access.js';

export interface SheetColumn { key: string; label: string; width: number; align?: 'right' | 'center' }
export interface SheetTable { title?: string; columns: SheetColumn[]; rows: Record<string, string | number>[]; footer?: Record<string, string | number> }
export interface Sheet { file: string; title: string; subtitle: string; summary: { label: string; value: string }[]; tables: SheetTable[]; note?: string }

const format = z.enum(['json', 'csv', 'pdf']).default('json');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month like 2026-04.');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const col = (key: string, label: string, width: number, align?: 'right' | 'center'): SheetColumn => ({ key, label, width, ...(align ? { align } : {}) });
const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const pct = (v: number | null) => (v === null ? '-' : `${v}%`);
const personName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

const schoolClock = async (tx: Tx, schoolId: string) => {
  const s = await getSettings(tx, schoolId, ['school.timezone', 'attendance.count_late_as_present']);
  return { today: todayIn(s['school.timezone']), lateIsPresent: s['attendance.count_late_as_present'] };
};

/** The days of a month as YYYY-MM-DD. */
function daysOf(m: string) {
  const [y, mm] = m.split('-').map(Number) as [number, number];
  return Array.from({ length: new Date(Date.UTC(y, mm, 0)).getUTCDate() }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`);
}
const monthName = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

/** A month sheet: one row per person, one narrow column per day, then the totals. */
async function monthSheet(
  tx: Tx, m: string, today: string, lateIsPresent: boolean,
  people: { id: string; first: Record<string, string | number> }[], lead: SheetColumn[], marks: { id: string; date: string; status: string }[],
) {
  const days = daysOf(m);
  const closed = new Set((await orm(tx).select({ date: holidays.date }).from(holidays).where(between(holidays.date, days[0]!, days[days.length - 1]!))).map((h) => h.date));
  const given = new Map(marks.map((x) => [`${x.id} ${x.date}`, x.status]));
  const off = (d: string) => (closed.has(d) ? '-' : new Date(`${d}T00:00:00Z`).getUTCDay() === 0 ? 'S' : '');
  const percents: number[] = [];
  const rows = people.map((p) => {
    const row: Record<string, string | number> = { ...p.first };
    const n = { days: 0, P: 0, A: 0, L: 0, H: 0 };
    for (const d of days) {
      const status = given.get(`${p.id} ${d}`) as 'P' | 'A' | 'L' | 'H' | undefined;
      row[`d${d.slice(8)}`] = status ?? (d <= today ? off(d) : '');
      if (status) { n.days++; n[status]++; }
    }
    const percent = attendancePercent({ present: n.P, late: n.L, halfDay: n.H, days: n.days }, lateIsPresent);
    if (percent !== null) percents.push(percent);
    return { ...row, p: n.P, a: n.A, l: n.L, h: n.H, percent: percent === null ? '-' : percent };
  });
  const average = percents.length ? Math.round((10 * percents.reduce((a, b) => a + b, 0)) / percents.length) / 10 : null;
  const columns = [
    ...lead, ...days.map((d) => col(`d${d.slice(8)}`, String(Number(d.slice(8))), 2.2, 'center')),
    col('p', 'P', 3, 'right'), col('a', 'A', 3, 'right'), col('l', 'L', 3, 'right'), col('h', 'H', 3, 'right'), col('percent', '%', 5, 'right'),
  ];
  return {
    columns, rows, average,
    markedDays: new Set(marks.map((x) => x.date)).size,
    note: 'P present, A absent, L late, H half day, S Sunday, - holiday. An empty box was not marked.',
  };
}

/** A section the caller may see, with its class. */
async function sectionOf(tx: Tx, a: ReturnType<typeof authOf>, sectionId: string) {
  const [s] = await orm(tx).select({ id: sections.id, section: sections.name, classId: classes.id, className: classes.name, grade: classes.grade })
    .from(sections).innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.id, sectionId), visibleSections(tx, a)));
  if (!s) throw notFound('Section');
  return s;
}

const studentsOf = (tx: Tx, sectionId: string) => orm(tx).select({
  id: students.id, rollNo: students.rollNo, admissionNo: students.admissionNo, firstName: students.firstName, lastName: students.lastName,
}).from(students).where(and(eq(students.sectionId, sectionId), eq(students.status, 'active')))
  .orderBy(sql`${students.rollNo} nulls last`, asc(students.firstName));

async function registerSheet(tx: Tx, a: ReturnType<typeof authOf>, schoolId: string, sectionId: string, m: string): Promise<Sheet> {
  const section = await sectionOf(tx, a, sectionId);
  const clock = await schoolClock(tx, schoolId);
  const list = await studentsOf(tx, sectionId);
  const days = daysOf(m);
  // By student, so a student who changed section keeps the month's earlier days.
  const marks = await orm(tx).select({ id: attendance.studentId, date: attendance.date, status: attendance.status }).from(attendance)
    .innerJoin(students, eq(students.id, attendance.studentId))
    .where(and(eq(students.sectionId, sectionId), eq(students.status, 'active'), between(attendance.date, days[0]!, days[days.length - 1]!)));
  const sheet = await monthSheet(tx, m, clock.today, clock.lateIsPresent,
    list.map((s) => ({ id: s.id, first: { roll: text(s.rollNo), name: personName(s) } })), [col('roll', 'Roll', 3), col('name', 'Student', 15)], marks);
  const name = `${section.className}-${section.section}`;
  return {
    file: `register-${name}-${m}`, title: 'ATTENDANCE REGISTER', subtitle: `${name} · ${monthName(m)}`,
    summary: [{ label: 'Students', value: String(list.length) }, { label: 'Days marked', value: String(sheet.markedDays) }, { label: 'Average attendance', value: pct(sheet.average) }],
    tables: [{ columns: sheet.columns, rows: sheet.rows }], note: sheet.note,
  };
}

async function staffSheet(tx: Tx, schoolId: string, m: string): Promise<Sheet> {
  const clock = await schoolClock(tx, schoolId);
  const days = daysOf(m);
  const list = await orm(tx).select({ id: users.id, name: users.name, designation: users.designation }).from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(ne(roles.key, 'parent'), eq(users.status, 'active'))).orderBy(asc(users.name));
  const marks = await orm(tx).select({ id: staffAttendance.userId, date: staffAttendance.date, status: staffAttendance.status }).from(staffAttendance)
    .where(between(staffAttendance.date, days[0]!, days[days.length - 1]!));
  const sheet = await monthSheet(tx, m, clock.today, clock.lateIsPresent,
    list.map((u) => ({ id: u.id, first: { name: u.name, designation: text(u.designation) } })), [col('name', 'Name', 13), col('designation', 'Designation', 9)], marks);
  return {
    file: `staff-attendance-${m}`, title: 'STAFF ATTENDANCE', subtitle: monthName(m),
    summary: [{ label: 'Staff', value: String(list.length) }, { label: 'Days marked', value: String(sheet.markedDays) }, { label: 'Average attendance', value: pct(sheet.average) }],
    tables: [{ columns: sheet.columns, rows: sheet.rows }], note: sheet.note,
  };
}

async function strengthSheet(tx: Tx, schoolId: string): Promise<Sheet> {
  const { today } = await schoolClock(tx, schoolId);
  const q = orm(tx);
  const all = await q.select({ id: sections.id, section: sections.name, className: classes.name }).from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId)).orderBy(asc(classes.grade), asc(sections.name));
  const counts = await q.select({ sectionId: students.sectionId, gender: students.gender, category: students.category, n: sql<number>`count(*)::int` })
    .from(students).where(eq(students.status, 'active')).groupBy(students.sectionId, students.gender, students.category);
  const label = (c: string | null) => c?.trim() || 'Not given';
  const categories = [...new Set(counts.map((c) => label(c.category)))].sort((a, b) => Number(a === 'Not given') - Number(b === 'Not given') || a.localeCompare(b));
  const keys = ['boys', 'girls', 'other', 'total', ...categories.map((_, i) => `c${i}`)];
  const rows = all.map((s) => {
    const row: Record<string, string | number> = { name: `${s.className}-${s.section}` };
    for (const k of keys) row[k] = 0;
    for (const c of counts.filter((x) => x.sectionId === s.id)) {
      for (const k of [c.gender === 'M' ? 'boys' : c.gender === 'F' ? 'girls' : 'other', 'total', `c${categories.indexOf(label(c.category))}`]) row[k] = Number(row[k]) + c.n;
    }
    return row;
  });
  const footer: Record<string, string | number> = { name: 'Total' };
  for (const k of keys) footer[k] = rows.reduce((t, r) => t + Number(r[k]), 0);
  return {
    file: `strength-${today}`, title: 'STUDENT STRENGTH', subtitle: `As on ${today}`,
    summary: [{ label: 'Students', value: String(footer.total) }, { label: 'Boys', value: String(footer.boys) }, { label: 'Girls', value: String(footer.girls) }],
    tables: [{
      columns: [col('name', 'Class', 10), col('boys', 'Boys', 5, 'right'), col('girls', 'Girls', 5, 'right'), col('other', 'Other', 5, 'right'), col('total', 'Total', 5, 'right'),
        ...categories.map((c, i) => col(`c${i}`, c, 5, 'right'))],
      rows, footer,
    }],
  };
}

/** Tabulation sheet of one exam for one section: every student, every subject, rank and subject averages. */
async function resultSheet(tx: Tx, a: ReturnType<typeof authOf>, examId: string, sectionId: string): Promise<Sheet> {
  const q = orm(tx);
  const [exam] = await q.select({ name: exams.name, status: exams.status, grading: exams.grading }).from(exams).where(eq(exams.id, examId));
  if (!exam) throw notFound('Exam');
  const section = await sectionOf(tx, a, sectionId);
  const papers = await q.select({ id: examPapers.id, subject: examPapers.subject, maxMarks: examPapers.maxMarks }).from(examPapers)
    .where(and(eq(examPapers.examId, examId), eq(examPapers.classId, section.classId))).orderBy(asc(examPapers.subject));
  if (!papers.length) throw badRequest(`${section.className} has no subjects in this exam.`);
  const list = await studentsOf(tx, sectionId);
  const given = await q.select({ studentId: examMarks.studentId, paperId: examMarks.paperId, marks: examMarks.marks, absent: examMarks.absent }).from(examMarks)
    .innerJoin(examPapers, eq(examPapers.id, examMarks.paperId))
    .where(and(eq(examPapers.examId, examId), eq(examPapers.classId, section.classId)));
  const rules = rulesFor((exam.grading as Grading | null) ?? (await currentGrading(tx)), section.grade);
  const mark = new Map(given.map((m) => [`${m.studentId} ${m.paperId}`, m]));

  const results = list.map((s) => {
    const own = papers.map((p) => mark.get(`${s.id} ${p.id}`));
    // A result is complete only when every subject has marks or an absence.
    const complete = own.every((m) => m && (m.absent || m.marks !== null));
    const started = own.some((m) => m);
    const total = own.reduce((t, m) => t + Number(m?.marks ?? 0), 0);
    const max = papers.reduce((t, p) => t + p.maxMarks, 0);
    const percent = percentOf(total, max)!;
    const passed = complete && own.every((m, i) => !m!.absent && gradeFor(rules, percentOf(Number(m!.marks), papers[i]!.maxMarks)!).passed);
    return { s, own, complete, started, total, max, percent, passed };
  });
  // Equal totals share a rank; only students who passed are ranked.
  const totals = results.filter((r) => r.passed).map((r) => r.total).sort((x, y) => y - x);
  const rows = results.map((r) => {
    const row: Record<string, string | number> = { roll: text(r.s.rollNo), name: personName(r.s) };
    r.own.forEach((m, i) => { row[`s${i}`] = !m || (!m.absent && m.marks === null) ? '' : m.absent ? 'AB' : Number(m.marks); });
    return {
      ...row, total: r.started ? r.total : '', percent: r.started ? r.percent : '', grade: r.complete ? gradeFor(rules, r.percent).grade ?? '' : '',
      result: !r.complete ? 'Incomplete' : r.passed ? 'Pass' : 'Fail', rank: r.passed ? totals.indexOf(r.total) + 1 : '',
    };
  });

  const complete = results.filter((r) => r.complete);
  const passed = complete.filter((r) => r.passed);
  const average = (values: number[]) => (values.length ? Math.round((10 * values.reduce((t, v) => t + v, 0)) / values.length) / 10 : null);
  const toppers = results.filter((r) => r.passed && r.total === totals[0]).map((r) => personName(r.s));
  const subjects = papers.map((p, i) => {
    const sat = results.map((r) => r.own[i]).filter((m) => m && !m.absent && m.marks !== null).map((m) => Number(m!.marks));
    const through = sat.filter((v) => gradeFor(rules, percentOf(v, p.maxMarks)!).passed).length;
    return { subject: p.subject, max: p.maxMarks, appeared: sat.length, passed: through, passPercent: sat.length ? percentOf(through, sat.length)! : '-', average: average(sat) ?? '-', highest: sat.length ? Math.max(...sat) : '-' };
  });
  const name = `${section.className}-${section.section}`;
  return {
    file: `result-${exam.name}-${name}`, title: 'RESULT SHEET', subtitle: `${exam.name} · ${name}${exam.status === 'published' ? '' : ' · Draft'}`,
    summary: [
      { label: 'Students', value: String(list.length) }, { label: 'Results complete', value: String(complete.length) }, { label: 'Passed', value: String(passed.length) },
      { label: 'Pass percentage', value: pct(complete.length ? percentOf(passed.length, complete.length) : null) },
      { label: 'Class average', value: pct(average(complete.map((r) => r.percent))) },
      { label: 'Topper', value: toppers.length ? `${toppers.join(', ')} (${totals[0]})` : '-' },
    ],
    tables: [
      {
        title: 'Marks',
        columns: [col('roll', 'Roll', 3), col('name', 'Student', 14), ...papers.map((p, i) => col(`s${i}`, `${p.subject} (${p.maxMarks})`, 7, 'right')),
          col('total', 'Total', 5, 'right'), col('percent', '%', 4, 'right'), col('grade', 'Grade', 4, 'center'), col('result', 'Result', 6, 'center'), col('rank', 'Rank', 3.5, 'right')],
        rows,
      },
      {
        title: 'Subject wise',
        columns: [col('subject', 'Subject', 14), col('max', 'Max', 5, 'right'), col('appeared', 'Appeared', 6, 'right'), col('passed', 'Passed', 6, 'right'),
          col('passPercent', 'Pass %', 6, 'right'), col('average', 'Average', 6, 'right'), col('highest', 'Highest', 6, 'right')],
        rows: subjects,
      },
    ],
  };
}

/** Every table of the report in one file, a blank line between them. */
const csvOf = (sheet: Sheet) => sheet.tables.map((t) => toCsv(t.footer ? [...t.rows, t.footer] : t.rows, t.columns)).join('\r\n').replace(/(?!^)﻿/g, '');

async function sendSheet(app: Parameters<FastifyPluginAsyncZod>[0], reply: FastifyReply, schoolId: string, req: any, sheet: Sheet, as: 'json' | 'csv' | 'pdf') {
  if (as === 'json') return sheet;
  // A file name goes into a header, so only plain characters are kept.
  const file = sheet.file.replace(/[^A-Za-z0-9._-]+/g, '-');
  if (as === 'csv') return reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${file}.csv"`).send(csvOf(sheet));
  const head = await withTenant(req, (tx) => schoolHead(tx as Tx, schoolId));
  await withLogo(app.deps.db, app.deps.config, head);
  const margin = 24;
  const pdf = await buildPdf({ size: 'A4', layout: 'landscape', margin, info: { Title: `${sheet.title} · ${sheet.subtitle}`, Author: head.name } }, (doc) => {
    const width = doc.page.width - margin * 2;
    const brand = colourOf(head.brand);
    let y = letterhead(doc, { ...head, brand }, sheet.title, sheet.subtitle, margin);
    line(doc, sheet.summary.map((s) => `${s.label}: ${s.value}`).join('    '), margin, y, width, { size: 9, bold: true });
    y += 18;
    for (const t of sheet.tables) {
      if (sheet.tables.length > 1 && t.title) {
        if (y > doc.page.height - 100) { doc.addPage(); y = 40; }
        line(doc, t.title, margin, y, width, { size: 10, bold: true });
        y += 16;
      }
      const cells = (r: Record<string, string | number>) => t.columns.map((c) => text(r[c.key]));
      // Many columns (a month of days) need small type and tight cells.
      const tight = t.columns.length > 14;
      y = table(doc, t.columns, t.rows.map(cells), margin, y, width, {
        brand, size: tight ? 7 : 9, rowHeight: tight ? 14 : 18, pad: tight ? 1.5 : 6, bottom: 44, ...(t.footer ? { footer: cells(t.footer) } : {}),
      }) + 14;
    }
    if (sheet.note) line(doc, sheet.note, margin, Math.min(y, doc.page.height - 44), width, { size: 8, color: MUTED });
  }, { note: 'Powered by VidyaOS', margin, pageNumbers: true });
  return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `inline; filename="${file}.pdf"`).send(pdf);
}

export const sheetsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  // Parents have their own screens; these sheets list whole classes.
  app.addHook('preHandler', async (req) => { if (authOf(req).isParent) throw forbidden(); });
  const tags = ['Reports'];

  app.get('/reports/register', {
    preHandler: requirePerm('reports.read', 'attendance.read'),
    schema: { tags, summary: 'Monthly attendance register of one section', querystring: z.object({ sectionId: z.string().uuid(), month, format }) },
  }, async (req, reply) => {
    const sheet = await withTenant(req, (tx) => registerSheet(tx, authOf(req), schoolOf(req), req.query.sectionId, req.query.month));
    return sendSheet(app, reply, schoolOf(req), req, sheet, req.query.format);
  });

  app.get('/reports/results', {
    preHandler: requirePerm('reports.read', 'exams.manage'),
    schema: { tags, summary: 'Result sheet of one exam for one section, with ranks and subject averages', querystring: z.object({ examId: z.string().uuid(), sectionId: z.string().uuid(), format }) },
  }, async (req, reply) => {
    const sheet = await withTenant(req, (tx) => resultSheet(tx, authOf(req), req.query.examId, req.query.sectionId));
    return sendSheet(app, reply, schoolOf(req), req, sheet, req.query.format);
  });

  app.get('/reports/strength', {
    preHandler: requirePerm('reports.read'),
    schema: { tags, summary: 'Students by class, section, gender and category', querystring: z.object({ format }) },
  }, async (req, reply) => {
    const sheet = await withTenant(req, (tx) => strengthSheet(tx, schoolOf(req)));
    return sendSheet(app, reply, schoolOf(req), req, sheet, req.query.format);
  });

  app.get('/reports/staff-attendance', {
    preHandler: requirePerm('hr.manage'),
    schema: { tags, summary: 'Monthly attendance of all staff', querystring: z.object({ month, format }) },
  }, async (req, reply) => {
    const sheet = await withTenant(req, (tx) => staffSheet(tx, schoolOf(req), req.query.month));
    return sendSheet(app, reply, schoolOf(req), req, sheet, req.query.format);
  });
};

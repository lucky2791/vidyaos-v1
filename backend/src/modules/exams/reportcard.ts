import { and, between, eq, sql } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { notFound } from '../../core/errors.js';
import { orm } from '../../core/orm.js';
import { academicYears, attendance, classes, examRemarks, exams, schools, sections, students, users } from '../../db/schema.js';
import { buildPdf, colourOf, dateText, factBox, INK, letterhead, line, MUTED, signatures, table, tint } from '../../core/pdfdesign.js';
import { studentResults } from './exams.routes.js';
import { schoolHead, withLogo } from '../schools/branding.js';
import type { Config } from '../../config.js';
import type { Db } from '../../core/db.js';

/** Data for one report card per student. Students without published marks in the exam are left out. */
export async function loadReportCards(tx: Tx, examId: string, studentIds: string[]) {
  const cards = [];
  let head: Awaited<ReturnType<typeof schoolHead>> | undefined;
  for (const studentId of studentIds) {
    const result = (await studentResults(tx, studentId)).find((r) => r.examId === examId);
    if (!result) continue;
    const q = orm(tx);
    const remark = q.select({ remark: examRemarks.remark }).from(examRemarks)
      .where(and(eq(examRemarks.examId, exams.id), eq(examRemarks.studentId, students.id)));
    // Present, late and half days count as attended.
    const attended = q.select({ percent: sql`round(100.0 * count(*) filter (where ${attendance.status} in ('P','L','H')) / nullif(count(*), 0), 1)` })
      .from(attendance).where(and(eq(attendance.studentId, students.id), between(attendance.date, academicYears.startsOn, academicYears.endsOn)));
    const [student] = await q.select({
      firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, rollNo: students.rollNo,
      className: classes.name, sectionName: sections.name, classTeacherName: users.name,
      schoolName: schools.name, schoolAddress: schools.address, schoolCity: schools.city, schoolPhone: schools.phone, schoolEmail: schools.email,
      schoolId: schools.id, yearName: academicYears.name, grading: exams.grading, publishedAt: exams.publishedAt,
      remark: sql<string | null>`${remark}`,
      attendancePercent: sql<number | null>`${attended}`,
    }).from(students)
      .innerJoin(classes, eq(classes.id, students.classId))
      .innerJoin(sections, eq(sections.id, students.sectionId))
      .innerJoin(schools, eq(schools.id, students.schoolId))
      .innerJoin(exams, eq(exams.id, examId))
      .innerJoin(academicYears, eq(academicYears.id, exams.academicYearId))
      .leftJoin(users, eq(users.id, sections.classTeacherId))
      .where(eq(students.id, studentId));
    head ??= await schoolHead(tx, student!.schoolId);
    cards.push({ ...student!, ...result, school: head });
  }
  if (!cards.length) throw notFound('Published result');
  return cards;
}

type Card = Awaited<ReturnType<typeof loadReportCards>>[number];

const MARGIN = 44;

/** Fetches the school logo, then draws the cards. Call outside database transactions. */
export async function printReportCards(db: Db, config: Config, cards: Card[]) {
  await withLogo(db, config, cards[0]!.school);
  return renderReportCards(cards);
}

/** One A4 page per student. */
export function renderReportCards(cards: Card[]): Promise<Buffer> {
  return buildPdf({ size: 'A4', margin: MARGIN, autoFirstPage: false, info: { Title: `Report card · ${cards[0].examName}`, Author: cards[0].schoolName } }, (doc) => {
    for (const card of cards) draw(doc, card);
  }, { note: 'Powered by VidyaOS', margin: MARGIN });
}

/** "A1 91-100, A2 81-90 ..." for the grading table the result was published with. */
function scaleOf(grading: Card['grading']) {
  if (!grading || grading.mode === 'marks') return [];
  const bands = [...grading.bands].sort((a: any, b: any) => b.minPercent - a.minPercent);
  return bands.map((b: any, i: number) => [b.grade, `${b.minPercent}-${i === 0 ? 100 : bands[i - 1].minPercent - 1}`] as [string, string]);
}

function draw(doc: PDFKit.PDFDocument, r: Card) {
  doc.addPage();
  const M = MARGIN;
  const W = doc.page.width - M * 2;
  const brand = colourOf(r.school.brand);
  const frame = () => doc.roundedRect(18, 18, doc.page.width - 36, doc.page.height - 36, 8).lineWidth(0.8).strokeColor(tint(brand, 0.45)).stroke().lineWidth(1);
  frame();

  let y = letterhead(doc, { ...r.school, brand }, 'REPORT CARD', `Academic year ${r.yearName}`, M);
  line(doc, r.examName, M, y, W, { size: 13, bold: true, align: 'center' });
  y += 24;

  y = factBox(doc, [
    ['Student', `${r.firstName} ${r.lastName}`.trim()],
    ['Admission no.', r.admissionNo],
    ['Class', `${r.className} - ${r.sectionName}`],
    ['Roll no.', r.rollNo ? String(r.rollNo) : '-'],
    ['Class teacher', r.classTeacherName ?? '-'],
    ['Attendance (this year)', r.attendancePercent === null ? '-' : `${r.attendancePercent}%`],
  ], M, y, W, brand, 3) + 14;

  const graded = r.subjects.some((s: any) => s.grade);
  // Long subject lists use tighter rows and may continue on a second page.
  // A break-up column only when some subject is marked in parts.
  const split = r.subjects.some((s: any) => s.parts);
  const breakUp = (s: any) => (!s.parts || s.absent ? '-' : s.parts.map((p: any) => `${p.name} ${Number(p.marks)}/${p.max}`).join(', '));
  y = table(doc, [
    { label: 'Subject', width: split ? 24 : 40 }, ...(split ? [{ label: 'Break-up', width: 34 }] : []),
    { label: split ? 'Max' : 'Max marks', width: split ? 8 : 15, align: 'right' as const }, { label: 'Obtained', width: split ? 12 : 15, align: 'right' as const },
    { label: 'Percent', width: split ? 11 : 14, align: 'right' as const }, { label: graded ? 'Grade' : 'Result', width: split ? 11 : 16, align: 'center' as const },
  ], r.subjects.map((s: any) => [
    s.subject, ...(split ? [breakUp(s)] : []), String(s.maxMarks), s.absent ? 'AB' : String(Number(s.marks)), s.absent ? '-' : `${s.percent}%`, s.grade ?? (s.passed ? 'Pass' : 'Not passed'),
  ]), M, y, W, {
    brand, rowHeight: r.subjects.length > 10 ? 18 : 22, size: 10, bottom: 70,
    footer: ['Total', ...(split ? [''] : []), String(r.total.maxMarks), String(Number(r.total.marks)), `${r.total.percent}%`, r.total.grade ?? '-'],
  }) + 16;

  // Everything below the marks stays together.
  if (y > doc.page.height - 300) {
    doc.addPage();
    frame();
    // A second page must still say whose it is.
    line(doc, `${`${r.firstName} ${r.lastName}`.trim()}  |  ${r.admissionNo}  |  ${r.examName} (continued)`, M, 40, W, { size: 9, bold: true });
    y = 62;
  }

  const tiles: [string, string, string?][] = [
    ['Percentage', `${r.total.percent}%`], ['Overall grade', r.total.grade ?? '-'],
    ['Result', r.total.passed ? 'PASS' : 'NOT PASSED', r.total.passed ? '#047857' : '#B91C1C'],
  ];
  const tw = (W - 20) / 3;
  tiles.forEach(([label, value, tone], i) => {
    const x = M + i * (tw + 10);
    doc.roundedRect(x, y, tw, 48, 6).fillAndStroke(tint(brand, 0.08), tint(brand, 0.35));
    line(doc, label.toUpperCase(), x, y + 8, tw, { size: 7, color: MUTED, align: 'center' });
    line(doc, value, x + 6, y + 22, tw - 12, { size: 17, bold: true, color: tone ?? INK, align: 'center' });
  });
  y += 62;

  const scale = scaleOf(r.grading);
  if (scale.length) {
    line(doc, 'Grade scale (percent)', M, y, W, { size: 8, bold: true, color: MUTED });
    y += 13;
    const sw = W / Math.max(scale.length, 6);
    // More grades than fit in one row wrap to the next.
    const perRow = Math.min(scale.length, 10);
    scale.forEach(([grade, range], i) => {
      const w = scale.length > 10 ? W / perRow : sw;
      const x = M + (i % perRow) * w;
      const top = y + Math.floor(i / perRow) * 28;
      doc.rect(x, top, w, 26).lineWidth(0.6).strokeColor('#D9DDE3').stroke().lineWidth(1);
      line(doc, grade, x + 2, top + 4, w - 4, { size: 9, bold: true, align: 'center' });
      line(doc, range, x + 2, top + 16, w - 4, { size: 7, color: MUTED, align: 'center' });
    });
    y += Math.ceil(scale.length / perRow) * 28 + 10;
  }

  const remarksH = Math.min(70, doc.page.height - 135 - y);
  if (remarksH > 34) {
    doc.roundedRect(M, y, W, remarksH, 6).lineWidth(0.8).strokeColor('#C9CED6').stroke().lineWidth(1);
    line(doc, "Class teacher's remarks", M + 10, y + 8, W - 20, { size: 8, bold: true, color: MUTED });
    if (r.remark) line(doc, r.remark, M + 10, y + 22, W - 20, { size: 10 });
    else for (let ry = y + 38; ry < y + remarksH - 6; ry += 20) doc.moveTo(M + 10, ry).lineTo(M + W - 10, ry).lineWidth(0.5).dash(1, { space: 2 }).strokeColor('#9CA3AF').stroke().undash().lineWidth(1);
  }

  signatures(doc, ['Class teacher', 'Principal', 'Parent / Guardian'], M, doc.page.height - 78);
  if (r.publishedAt) line(doc, `Result declared on ${dateText(r.publishedAt)}`, M, doc.page.height - 56, W, { size: 7.5, color: MUTED, align: 'center' });
}

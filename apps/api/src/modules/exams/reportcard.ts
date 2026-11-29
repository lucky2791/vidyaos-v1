import PDFDocument from 'pdfkit';
import type { Tx } from '../../core/db.js';
import { notFound } from '../../core/errors.js';
import { withHindi } from '../../core/pdf.js';
import { studentResults } from './exams.routes.js';

/** Data for one report card per student. Students without published marks in the exam are left out. */
export async function loadReportCards(tx: Tx, examId: string, studentIds: string[]) {
  const cards = [];
  for (const studentId of studentIds) {
    const result = (await studentResults(tx, studentId)).find((r) => r.examId === examId);
    if (!result) continue;
    const [student] = await tx<any[]>`
      select st.first_name, st.last_name, st.admission_no, st.roll_no, c.name as class_name, se.name as section_name, u.name as class_teacher_name,
        s.name as school_name, s.address as school_address, s.city as school_city, s.phone as school_phone, s.email as school_email,
        s.board, s.brand_color, y.name as year_name,
        (select round(100.0 * count(*) filter (where status in ('P','L','H')) / nullif(count(*), 0), 1) from attendance a
          where a.student_id = st.id and a.date between y.starts_on and y.ends_on) as attendance_percent
      from students st join classes c on c.id = st.class_id join sections se on se.id = st.section_id
      join schools s on s.id = st.school_id join exams e on e.id = ${examId} join academic_years y on y.id = e.academic_year_id
      left join users u on u.id = se.class_teacher_id
      where st.id = ${studentId}`;
    cards.push({ ...student, ...result });
  }
  if (!cards.length) throw notFound('Published result');
  return cards;
}

type Card = Awaited<ReturnType<typeof loadReportCards>>[number];

/** One A4 page per student. */
export function renderReportCards(cards: Card[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = withHindi(new PDFDocument({ size: 'A4', margin: 48, autoFirstPage: false, info: { Title: `Report card · ${cards[0].examName}`, Author: cards[0].schoolName } }));
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    for (const card of cards) draw(doc, card);
    doc.end();
  });
}

function draw(doc: PDFKit.PDFDocument, r: Card) {
  doc.addPage();
  const L = 48;
  const W = doc.page.width - 96;
  const brand = r.brandColor || '#2D5BFF';
  doc.rect(0, 0, doc.page.width, 100).fill(brand);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(19).text(r.schoolName, L, 28, { width: W });
  doc.font('Helvetica').fontSize(9).text([r.schoolAddress, r.schoolCity].filter(Boolean).join(', ') || ' ', { width: W });
  doc.text([r.schoolPhone, r.schoolEmail, r.board].filter(Boolean).join('  ·  ') || ' ', { width: W });

  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(14).text(`REPORT CARD · ${r.examName}`, L, 124, { width: W });
  doc.font('Helvetica').fontSize(9).fillColor('#6B7280').text(`Academic year ${r.yearName}`, { width: W });

  const meta: [string, string][] = [
    ['Student', `${r.firstName} ${r.lastName}`.trim()],
    ['Admission no.', r.admissionNo],
    ['Class', `${r.className} - ${r.sectionName}${r.rollNo ? `  ·  Roll ${r.rollNo}` : ''}`],
    ['Class teacher', r.classTeacherName ?? '-'],
    ['Attendance (year)', r.attendancePercent === null ? '-' : `${r.attendancePercent}%`],
  ];
  let y = 172;
  doc.fontSize(10);
  for (const [k, v] of meta) {
    doc.fillColor('#6B7280').text(k, L, y, { width: 110 });
    doc.fillColor('#111827').text(v, L + 120, y, { width: W - 120 });
    y += 17;
  }

  const row = (cells: string[], bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor('#111827');
    doc.text(cells[0], L, y, { width: 210, lineBreak: false, ellipsis: true });
    doc.text(cells[1], L + 215, y, { width: 80, align: 'right' });
    doc.text(cells[2], L + 300, y, { width: 80, align: 'right' });
    doc.text(cells[3], L + 385, y, { width: W - 385, align: 'right' });
    y += 18;
  };
  const rule = () => { doc.moveTo(L, y).lineTo(L + W, y).strokeColor('#E5E7EB').stroke(); y += 8; };
  y += 12;
  rule();
  row(['Subject', 'Max marks', 'Obtained', 'Grade'], true);
  rule();
  for (const s of r.subjects) {
    // Long mark lists continue on a new page.
    if (y > doc.page.height - 170) { doc.addPage(); y = 60; }
    row([s.subject, String(s.maxMarks), s.absent ? 'AB' : String(s.marks), s.grade ?? (s.passed ? '-' : 'Not passed')]);
  }
  rule();
  row(['Total', String(r.total.maxMarks), String(r.total.marks), r.total.grade ?? '-'], true);
  y += 8;
  doc.font('Helvetica-Bold').fontSize(12).fillColor(brand)
    .text(`Percentage: ${r.total.percent}%     Result: ${r.total.passed ? 'PASS' : 'NOT PASSED'}`, L, y, { width: W });

  const sign = doc.page.height - 110;
  doc.font('Helvetica').fontSize(9).fillColor('#6B7280');
  for (const [i, label] of ['Class teacher', 'Principal', 'Parent'].entries()) {
    const x = L + i * (W / 3);
    doc.moveTo(x, sign).lineTo(x + W / 3 - 30, sign).strokeColor('#9CA3AF').stroke();
    doc.text(label, x, sign + 6, { width: W / 3 - 30, align: 'center' });
  }
  doc.fontSize(7.5).fillColor('#9CA3AF').text('Powered by VidyaOS', L, doc.page.height - 62, { width: W, align: 'center' });
}

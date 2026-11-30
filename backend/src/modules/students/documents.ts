import { buildPdf, colourOf, dateText, letterhead, line, MUTED, signatures, tint, type SchoolHead } from '../../core/pdfdesign.js';

export interface CertificateData {
  title: string; name: string; admissionNo: string; gender: string; dob: string | null; father: string; mother: string; className: string;
  admittedOn: string; category: string; apaarId: string; pen: string; leavingDate: string; reason: string; conduct: string; purpose: string; duesNote: string;
}

const day = (d: string | null) => (d ? dateText(`${d}T12:00:00+05:30`) : '-');

/**
 * A plain certificate on the school's letterhead. Boards prescribe their own
 * transfer-certificate formats: a school should compare this with the one it must use.
 */
export function certificatePdf(school: SchoolHead, number: string, issuedOn: string, d: CertificateData) {
  const M = 54;
  const color = colourOf(school.brand);
  const child = d.gender === 'F' ? 'daughter' : d.gender === 'M' ? 'son' : 'ward';
  return buildPdf({ size: 'A4', margin: M, info: { Title: `${d.title} ${number}`, Author: school.name } }, (doc) => {
    const W = doc.page.width - M * 2;
    let y = letterhead(doc, { ...school, brand: color }, d.title.toUpperCase(), number, M) + 18;
    const para = (text: string) => {
      doc.font('Helvetica').fontSize(11.5).fillColor('#111827').text(text, M, y, { width: W, lineGap: 5, align: 'justify' });
      y = doc.y + 14;
    };
    const parents = [d.father, d.mother].filter(Boolean).join(' and ');
    if (d.title === 'Bonafide Certificate') {
      para(`This is to certify that ${d.name}${parents ? `, ${child} of ${parents},` : ''} is a bonafide student of this school, studying in class ${d.className} under admission number ${d.admissionNo}. As per the school record the date of birth is ${day(d.dob)}.`);
      para(`This certificate is issued on request${d.purpose ? ` for the purpose of ${d.purpose}` : ''}.`);
    } else if (d.title === 'Character Certificate') {
      para(`This is to certify that ${d.name}${parents ? `, ${child} of ${parents},` : ''} (admission number ${d.admissionNo}, class ${d.className}) has been a student of this school since ${day(d.admittedOn)}.`);
      para(`To the best of our knowledge the student's character and conduct have been ${d.conduct.toLowerCase()}.`);
    } else {
      const rows: [string, string][] = [
        ['Name of the student', d.name], ['Admission number', d.admissionNo], ["Father's / guardian's name", d.father || '-'], ["Mother's name", d.mother || '-'],
        ['Date of birth', day(d.dob)], ['Category', d.category || '-'], ['APAAR ID', d.apaarId || '-'], ['PEN', d.pen || '-'],
        ['Date of admission', day(d.admittedOn)], ['Class last studied', d.className], ['Date of leaving', day(d.leavingDate)],
        ['Reason for leaving', d.reason || '-'], ['General conduct', d.conduct], ['Fees', d.duesNote],
      ];
      for (const [i, [label, value]] of rows.entries()) {
        if (i % 2 === 0) doc.rect(M, y - 4, W, 22).fill(tint(color, 0.06));
        line(doc, `${i + 1}.  ${label}`, M + 8, y + 2, W * 0.45, { size: 10, color: MUTED });
        line(doc, value, M + W * 0.5, y + 2, W * 0.48, { size: 10.5, bold: true });
        y += 22;
      }
      y += 12;
    }
    line(doc, `Date of issue: ${day(issuedOn)}`, M, y + 6, W, { size: 10, color: MUTED });
    signatures(doc, ['Class teacher', 'Office', 'Principal (with seal)'], M, doc.page.height - 92);
  }, { note: 'Valid only with the signature and seal of the school.', margin: M, pageNumbers: false });
}

interface CardStudent { firstName: string; lastName: string; admissionNo: string; rollNo: number | null; dob: string | null; bloodGroup: string | null; address: string | null; className: string; sectionName: string; guardian: string | null; phone: string | null }

/** Eight cards to an A4 page, each with a box where a photograph is pasted. */
export function idCardsPdf(school: SchoolHead, year: string, students: CardStudent[]) {
  const M = 28;
  const color = colourOf(school.brand);
  return buildPdf({ size: 'A4', margin: M, info: { Title: 'Identity cards', Author: school.name } }, (doc) => {
    const gap = 10;
    const w = (doc.page.width - M * 2 - gap) / 2;
    const h = (doc.page.height - M * 2 - gap * 3) / 4;
    students.forEach((s, i) => {
      if (i && i % 8 === 0) doc.addPage();
      const x = M + (i % 2) * (w + gap);
      const y = M + Math.floor((i % 8) / 2) * (h + gap);
      doc.roundedRect(x, y, w, h, 8).lineWidth(1).strokeColor(color).stroke();
      doc.rect(x + 1, y + 1, w - 2, 30).fill(color);
      line(doc, school.name, x + 8, y + 8, w - 16, { size: 10, bold: true, color: '#FFFFFF', align: 'center' });
      line(doc, `IDENTITY CARD ${year}`, x + 8, y + 21, w - 16, { size: 6.5, color: '#FFFFFF', align: 'center' });
      doc.rect(x + 10, y + 40, 56, 68).dash(2, { space: 2 }).strokeColor(MUTED).stroke().undash();
      line(doc, 'Photo', x + 10, y + 70, 56, { size: 7, color: MUTED, align: 'center' });
      const tx = x + 76;
      line(doc, `${s.firstName} ${s.lastName}`.trim(), tx, y + 40, w - 86, { size: 11, bold: true });
      const facts: [string, string][] = [
        ['Class', `${s.className} - ${s.sectionName}${s.rollNo ? `  ·  Roll ${s.rollNo}` : ''}`], ['Adm. no.', s.admissionNo], ['DOB', day(s.dob)],
        ['Blood', s.bloodGroup ?? '-'], ['Parent', s.guardian ?? '-'], ['Phone', s.phone?.replace(/^\+91/, '') ?? '-'],
      ];
      facts.forEach(([label, value], n) => {
        line(doc, label, tx, y + 57 + n * 11, 40, { size: 7, color: MUTED });
        line(doc, value, tx + 42, y + 57 + n * 11, w - 128, { size: 8 });
      });
      if (s.address) line(doc, s.address, x + 10, y + h - 30, w - 20, { size: 7, color: MUTED });
      line(doc, 'Principal', x + w - 80, y + h - 14, 70, { size: 7, color: MUTED, align: 'right' });
    });
  }, { note: '', margin: M, pageNumbers: false });
}

interface AdmitStudent { firstName: string; lastName: string; admissionNo: string; rollNo: number | null; className: string; sectionName: string }

/** Two admit cards to an A4 page. Dates and times are written in: the exam has no date sheet. */
export function admitCardsPdf(school: SchoolHead, exam: string, subjects: string[], students: AdmitStudent[]) {
  const M = 36;
  const color = colourOf(school.brand);
  return buildPdf({ size: 'A4', margin: M, info: { Title: `Admit cards ${exam}`, Author: school.name } }, (doc) => {
    const W = doc.page.width - M * 2;
    const half = doc.page.height / 2;
    students.forEach((s, i) => {
      if (i && i % 2 === 0) doc.addPage();
      const top = i % 2 ? half + 14 : M;
      line(doc, school.name, M, top, W, { size: 13, bold: true, color, align: 'center' });
      line(doc, `ADMIT CARD · ${exam}`, M, top + 18, W, { size: 10, align: 'center' });
      doc.moveTo(M, top + 36).lineTo(M + W, top + 36).strokeColor(color).stroke();
      line(doc, `${s.firstName} ${s.lastName}`.trim(), M, top + 46, W * 0.6, { size: 12, bold: true });
      line(doc, `Class ${s.className} - ${s.sectionName}   Roll ${s.rollNo ?? '-'}   Adm. no. ${s.admissionNo}`, M, top + 64, W, { size: 9.5 });
      let y = top + 86;
      const row = Math.min(18, (half - 190) / Math.max(1, subjects.length));
      line(doc, 'Subject', M, y, W * 0.45, { size: 8, color: MUTED });
      line(doc, 'Date and time', M + W * 0.45, y, W * 0.3, { size: 8, color: MUTED });
      line(doc, "Invigilator's sign", M + W * 0.75, y, W * 0.25, { size: 8, color: MUTED });
      for (const subject of subjects) {
        y += row;
        line(doc, subject, M, y, W * 0.45, { size: 9.5 });
        doc.moveTo(M, y + row - 4).lineTo(M + W, y + row - 4).lineWidth(0.5).strokeColor('#D9DDE3').stroke().lineWidth(1);
      }
      line(doc, 'Class teacher', M, top + half - 66, 150, { size: 8.5, color: MUTED });
      line(doc, 'Principal', M + W - 150, top + half - 66, 150, { size: 8.5, color: MUTED, align: 'right' });
      if (i % 2 === 0) doc.moveTo(M, half).lineTo(M + W, half).dash(3, { space: 3 }).strokeColor(MUTED).stroke().undash();
    });
  }, { note: '', margin: M, pageNumbers: false });
}

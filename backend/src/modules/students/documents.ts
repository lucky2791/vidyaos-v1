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

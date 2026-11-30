import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CBSE_GRADING } from '../src/modules/exams/grading.domain.js';
import { renderReportCards } from '../src/modules/exams/reportcard.js';
import { renderInvoicePdf } from '../src/modules/fees/invoicepdf.js';
import { renderReceiptPdf } from '../src/modules/fees/receipt.js';

const pages = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g)?.length ?? 0;
const keep = (name: string, pdf: Buffer) => { if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}/${name}.pdf`, pdf); return pdf; };

const school = 'श्री काशी विश्वनाथ सनातन धर्म इण्टर कॉलेज एवं पब्लिक स्कूल';
const feeLines = (n: number) => Array.from({ length: n }, (_, i) => ({ description: `Fee head ${i + 1} with a rather long description of what it covers`, amountPaise: 123456 }));

describe('printed documents with awkward data', () => {
  it('receipt: long names and many fee heads', async () => {
    const base: any = {
      receiptNo: 'RCT-2026-99999', schoolName: school,
      school: { name: school, address: 'A very long address line, near the old market, opposite the railway station, Varanasi', city: 'Varanasi',
        phone: '+91 542 000 0000', email: 'office@a-very-long-school-domain-name.example' }, firstName: 'आरव', lastName: 'मौर्य', paidAt: '2026-11-29T05:00:00Z',
      admissionNo: 'KVP/2026/2316', className: 'Class 12 Science', sectionName: 'A', invoiceNumber: 'INV-2026-00001', periodLabel: 'Apr 2026 to Mar 2027', method: 'bank_transfer',
      reference: 'UTR1234567890123456789012345', amountPaise: 9999999999, subtotalPaise: 9999999999, lateFeePaise: 5000, discountPaise: 2500, paidPaise: 1000, receivedByName: 'Alok Kesarwani',
    };
    expect(pages(keep('receipt-short', await renderReceiptPdf({ ...base, lines: feeLines(2) })))).toBe(1);
    expect(pages(keep('receipt-long', await renderReceiptPdf({ ...base, lines: feeLines(24) })))).toBe(2);
  });

  it('invoice: cancelled, and one with many lines and payments', async () => {
    const inv: any = {
      number: 'INV-2026-00001', firstName: 'Aarav', lastName: 'Maurya', admissionNo: 'KVP/1', className: 'Class 5', sectionName: 'A', periodLabel: 'Nov 2026',
      issueDate: '2026-11-01', dueDate: '2026-11-10', status: 'cancelled', subtotalPaise: 180000, lateFeePaise: 0, discountPaise: 0, paidPaise: 0, totalPaise: 180000, balancePaise: 180000,
      lines: feeLines(1), payments: [],
    };
    const head = { name: school, city: 'Varanasi', board: 'UP Board' };
    expect(pages(keep('invoice-cancelled', await renderInvoicePdf({ inv, school: { ...head, brand: 'not-a-colour', logoRow: null } })))).toBe(1);
    const payments = Array.from({ length: 12 }, (_, i) => ({ receiptNo: `RCT-${i}`, paidAt: '2026-11-02', method: 'cash', amountPaise: 1000 }));
    const many = keep('invoice-long', await renderInvoicePdf({ inv: { ...inv, status: 'partial', lines: feeLines(30), payments }, school: { ...head, logoRow: null } }));
    expect(pages(many)).toBe(2);
  });

  it('report cards: many subjects, marks-only grading, one student per page', async () => {
    const card = (subjects: number, grading: unknown): any => ({
      school: { name: school, address: 'Lanka', city: 'Varanasi', brand: '#0F766E', board: 'UP Board', logo: Buffer.from('not a picture') }, schoolName: school, yearName: '2026-27', examName: 'वार्षिक परीक्षा (Annual)',
      firstName: 'आरव', lastName: 'मौर्य', admissionNo: 'KVP/1', className: 'Class 12', sectionName: 'A', rollNo: null, classTeacherName: null, attendancePercent: null,
      publishedAt: '2026-11-25', grading,
      subjects: Array.from({ length: subjects }, (_, i) => ({ subject: `Subject ${i + 1} · हिन्दी साहित्य`, maxMarks: 100, marks: i === 0 ? null : 70, absent: i === 0, percent: 70, grade: null, passed: i !== 0 })),
      total: { marks: 70 * (subjects - 1), maxMarks: 100 * subjects, percent: 66.5, grade: null, passed: false },
    });
    expect(pages(keep('cards-two', await renderReportCards([card(6, CBSE_GRADING), card(6, { mode: 'marks', bands: [], passPercent: 33 })])))).toBe(2);
    expect(pages(keep('card-long', await renderReportCards([card(24, CBSE_GRADING)])))).toBe(2);
    expect(pages(keep('card-12', await renderReportCards([card(12, CBSE_GRADING)])))).toBeLessThanOrEqual(2);
  });
});

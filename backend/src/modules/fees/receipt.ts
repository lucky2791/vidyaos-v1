import { desc, eq, getTableColumns } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { classes, invoiceLines, invoices, payments, schools, sections, students, users } from '../../db/schema.js';
import { notFound } from '../../core/errors.js';
import { buildPdf, colourOf, dateTimeText, factBox, line, money, MUTED, signatures, stamp, table, tint, letterhead } from '../../core/pdfdesign.js';
import { rupeesInWords } from './fees.domain.js';
import { schoolHead } from '../schools/branding.js';

export async function loadReceipt(tx: Tx, paymentId: string) {
  const q = orm(tx);
  const [p] = await q.select({
    ...getTableColumns(payments),
    invoiceNumber: invoices.number, periodLabel: invoices.periodLabel, subtotalPaise: invoices.subtotalPaise, lateFeePaise: invoices.lateFeePaise,
    discountPaise: invoices.discountPaise, paidPaise: invoices.paidPaise,
    firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, className: classes.name, sectionName: sections.name,
    schoolName: schools.name, schoolAddress: schools.address, schoolCity: schools.city, schoolPhone: schools.phone, schoolEmail: schools.email,
    receivedByName: users.name,
  }).from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .innerJoin(students, eq(students.id, payments.studentId))
    .innerJoin(classes, eq(classes.id, students.classId))
    .innerJoin(sections, eq(sections.id, students.sectionId))
    .innerJoin(schools, eq(schools.id, payments.schoolId))
    .leftJoin(users, eq(users.id, payments.receivedBy))
    .where(eq(payments.id, paymentId));
  if (!p) throw notFound('Receipt');
  const lines = await q.select({ description: invoiceLines.description, amountPaise: invoiceLines.amountPaise }).from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, p.invoiceId)).orderBy(desc(invoiceLines.amountPaise));
  return { ...p, lines, school: await schoolHead(tx, p.schoolId) };
}

export const METHOD_NAME: Record<string, string> = { upi: 'UPI', card: 'Card', netbanking: 'Net banking', cash: 'Cash', cheque: 'Cheque', bank_transfer: 'Bank transfer' };

/** An A5 fee receipt. */
export function renderReceiptPdf(r: Awaited<ReturnType<typeof loadReceipt>>): Promise<Buffer> {
  const M = 30;
  const color = colourOf(r.school.brand);
  return buildPdf({ size: 'A5', margin: M, info: { Title: `Receipt ${r.receiptNo}`, Author: r.schoolName } }, (doc) => {
    const W = doc.page.width - M * 2;
    let y = letterhead(doc, { ...r.school, board: null, brand: color }, 'FEE RECEIPT', r.receiptNo, M);

    y = factBox(doc, [
      ['Student', `${r.firstName} ${r.lastName}`.trim()],
      ['Date', dateTimeText(r.paidAt)],
      ['Admission no.', r.admissionNo],
      ['Class', `${r.className} - ${r.sectionName}`],
      ['Invoice', `${r.invoiceNumber} (${r.periodLabel})`],
      ['Paid by', `${METHOD_NAME[r.method] ?? r.method}${r.reference ? ` | ${r.reference}` : r.gatewayPaymentId ? ` | ${r.gatewayPaymentId}` : ''}`],
    ], M, y, W, color) + 10;

    const rows: string[][] = r.lines.map((l: any, i: number) => [String(i + 1), l.description, money(l.amountPaise)]);
    if (r.lateFeePaise) rows.push(['', 'Late fee', money(r.lateFeePaise)]);
    if (r.discountPaise) rows.push(['', 'Concession', `- ${money(r.discountPaise)}`]);
    y = table(doc, [{ label: '#', width: 8 }, { label: 'Fee head (this invoice)', width: 62 }, { label: 'Amount (Rs.)', width: 30, align: 'right' }], rows, M, y, W, {
      brand: color, rowHeight: 16, size: 8.5, bottom: 190, footer: ['', 'Invoice total', money(r.subtotalPaise + r.lateFeePaise - r.discountPaise)],
    }) + 10;

    doc.roundedRect(M, y, W, 42, 6).fillAndStroke(tint(color, 0.1), color);
    line(doc, 'AMOUNT RECEIVED', M + 10, y + 7, W / 2, { size: 7, color: MUTED });
    line(doc, `Rs. ${money(r.amountPaise)}`, M + W / 2, y + 7, W / 2 - 10, { size: 15, bold: true, color, align: 'right' });
    line(doc, rupeesInWords(r.amountPaise), M + 10, y + 28, W - 20, { size: 8 });
    y += 50;

    const balance = Math.max(0, r.subtotalPaise + r.lateFeePaise - r.discountPaise - r.paidPaise);
    line(doc, 'Balance on this invoice after all payments', M, y, W - 100, { size: 8.5, color: MUTED });
    line(doc, `Rs. ${money(balance)}`, M + W - 100, y, 100, { size: 9, bold: true, align: 'right' });
    y += 22;

    stamp(doc, balance === 0 ? 'PAID' : 'PART PAID', balance === 0 ? '#047857' : '#B45309', M + 4, Math.min(y, doc.page.height - 100));
    if (r.receivedByName) line(doc, r.receivedByName, doc.page.width - M - 140, doc.page.height - 71, 140, { size: 8.5, align: 'center' });
    signatures(doc, ['Received by / Authorised signatory'], M, doc.page.height - 58);
  }, { note: 'Computer-generated receipt. Please keep it for your records. Powered by VidyaOS', margin: M, pageNumbers: true });
}

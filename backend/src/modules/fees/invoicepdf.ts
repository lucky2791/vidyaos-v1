import { eq } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { invoices } from '../../db/schema.js';
import { buildPdf, colourOf, dateText, factBox, letterhead, line, money, MUTED, signatures, stamp, table, tint } from '../../core/pdfdesign.js';
import { rupeesInWords } from './fees.domain.js';
import { getInvoice } from './fees.service.js';
import { schoolHead } from '../schools/branding.js';
import { METHOD_NAME } from './receipt.js';

/** The caller must already have checked access to the invoice. */
export async function loadInvoicePdf(tx: Tx, invoiceId: string) {
  const inv = await getInvoice(tx, invoiceId);
  const [row] = await orm(tx).select({ schoolId: invoices.schoolId }).from(invoices).where(eq(invoices.id, invoiceId));
  const school = await schoolHead(tx, row!.schoolId);
  return { inv, school };
}

const STATUS: Record<string, [string, string]> = {
  paid: ['PAID', '#047857'], partial: ['PART PAID', '#B45309'], overdue: ['OVERDUE', '#B91C1C'], cancelled: ['CANCELLED', '#B91C1C'], due: ['DUE', '#1D4ED8'],
};

/** An A4 fee invoice, with the payments made against it. */
export function renderInvoicePdf({ inv, school }: Awaited<ReturnType<typeof loadInvoicePdf>>): Promise<Buffer> {
  const M = 44;
  const color = colourOf(school.brand);
  const cancelled = inv.status === 'cancelled';
  return buildPdf({ size: 'A4', margin: M, info: { Title: `Invoice ${inv.number}`, Author: school.name } }, (doc) => {
    const W = doc.page.width - M * 2;
    let y = letterhead(doc, { ...school, brand: color }, 'FEE INVOICE', inv.number, M);

    y = factBox(doc, [
      ['Student', `${inv.firstName} ${inv.lastName}`.trim()],
      ['Admission no.', inv.admissionNo],
      ['Class', `${inv.className} - ${inv.sectionName}`],
      ['Period', inv.periodLabel],
      ['Issue date', dateText(inv.issueDate)],
      ['Due date', dateText(inv.dueDate)],
    ], M, y, W, color, 3) + 14;

    const rows: string[][] = inv.lines.map((l: any, i: number) => [String(i + 1), l.description, money(l.amountPaise)]);
    y = table(doc, [{ label: '#', width: 7 }, { label: 'Fee head', width: 68 }, { label: 'Amount (Rs.)', width: 25, align: 'right' }], rows, M, y, W, { brand: color, rowHeight: 20, size: 10, bottom: 250 }) + 10;

    // Totals, aligned under the amount column.
    const tw = 230;
    const tx = M + W - tw;
    const totals: [string, string][] = [['Fee amount', money(inv.subtotalPaise)]];
    if (inv.lateFeePaise) totals.push(['Late fee', money(inv.lateFeePaise)]);
    if (inv.discountPaise) totals.push(['Concession', `- ${money(inv.discountPaise)}`]);
    totals.push(['Total', money(inv.totalPaise)], ['Paid', money(inv.paidPaise)]);
    const top = y;
    for (const [label, value] of totals) {
      line(doc, label, tx + 8, y + 3, 110, { size: 9.5, bold: label === 'Total', color: label === 'Total' ? undefined : MUTED });
      line(doc, value, tx + 118, y + 3, tw - 126, { size: 9.5, bold: label === 'Total', align: 'right' });
      y += 16;
    }
    const balance = cancelled ? 0 : Math.max(0, inv.balancePaise);
    doc.roundedRect(tx, y + 3, tw, 30, 5).fillAndStroke(tint(color, 0.1), color);
    line(doc, 'Balance due', tx + 8, y + 13, 90, { size: 10, bold: true });
    line(doc, `Rs. ${money(balance)}`, tx + 98, y + 11, tw - 106, { size: 13, bold: true, color, align: 'right' });
    y += 40;

    const [label, tone] = STATUS[inv.status] ?? STATUS.due!;
    stamp(doc, label, tone, M + 20, top + 18);
    if (balance > 0) line(doc, `In words: ${rupeesInWords(balance)}`, M, y, W, { size: 8.5, color: MUTED });
    y += 22;

    if (inv.payments.length) {
      line(doc, 'Payments received', M, y, W, { size: 10, bold: true });
      y = table(doc, [
        { label: 'Receipt no.', width: 26 }, { label: 'Date', width: 22 }, { label: 'Paid by', width: 27 }, { label: 'Amount (Rs.)', width: 25, align: 'right' },
      ], inv.payments.map((p: any) => [p.receiptNo, dateText(p.paidAt), METHOD_NAME[p.method] ?? p.method, money(p.amountPaise)]), M, y + 16, W, { brand: color, bottom: 130 }) + 14;
    }
    if (balance > 0) line(doc, `Please pay by ${dateText(inv.dueDate)}, at the school fee counter or in the VidyaOS app. A late fee may apply after the due date.`, M, y, W, { size: 8.5, color: MUTED });

    if (y > doc.page.height - 130) doc.addPage();
    signatures(doc, ['Authorised signatory'], M, doc.page.height - 74);
  }, { note: 'Computer-generated invoice. Powered by VidyaOS', margin: M, pageNumbers: true });
}

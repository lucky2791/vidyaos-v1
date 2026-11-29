import PDFDocument from 'pdfkit';
import type { Tx } from '../../core/db.js';
import { notFound } from '../../core/errors.js';
import { withHindi } from '../../core/pdf.js';
import { rupeesInWords } from './fees.domain.js';

const inr = (paise: number) => 'Rs. ' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function loadReceipt(tx: Tx, paymentId: string) {
  const [p] = await tx<any[]>`
    select p.*, i.number as invoice_number, i.period_label, i.subtotal_paise, i.late_fee_paise, i.discount_paise, i.paid_paise,
           st.first_name, st.last_name, st.admission_no, c.name as class_name, se.name as section_name,
           s.name as school_name, s.address as school_address, s.city as school_city, s.phone as school_phone, s.email as school_email,
           u.name as received_by_name
    from payments p join invoices i on i.id = p.invoice_id join students st on st.id = p.student_id
    join classes c on c.id = st.class_id join sections se on se.id = st.section_id join schools s on s.id = p.school_id
    left join users u on u.id = p.received_by
    where p.id = ${paymentId}`;
  if (!p) throw notFound('Receipt');
  const lines = await tx<{ description: string; amountPaise: number }[]>`select description, amount_paise from invoice_lines where invoice_id = ${p.invoiceId} order by amount_paise desc`;
  return { ...p, lines };
}

/** Renders an A5 fee receipt as a PDF buffer. */
export function renderReceiptPdf(r: Awaited<ReturnType<typeof loadReceipt>>, brand = '#2D5BFF'): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = withHindi(new PDFDocument({ size: 'A5', margin: 36, info: { Title: `Receipt ${r.receiptNo}`, Author: r.schoolName } }));
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const W = doc.page.width - 72;
    doc.rect(0, 0, doc.page.width, 86).fill(brand);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(16).text(r.schoolName, 36, 26, { width: W });
    doc.font('Helvetica').fontSize(8.5).text([r.schoolAddress, r.schoolCity].filter(Boolean).join(', ') || ' ', { width: W });
    doc.text([r.schoolPhone, r.schoolEmail].filter(Boolean).join('  ·  ') || ' ', { width: W });

    doc.fillColor('#111827').font('Helvetica-Bold').fontSize(13).text('FEE RECEIPT', 36, 104);
    doc.font('Helvetica').fontSize(9).fillColor('#4B5563');
    const meta: [string, string][] = [
      ['Receipt no.', r.receiptNo],
      ['Date', new Date(r.paidAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })],
      ['Student', `${r.firstName} ${r.lastName}`.trim()],
      ['Admission no.', r.admissionNo],
      ['Class', `${r.className} - ${r.sectionName}`],
      ['Invoice', `${r.invoiceNumber} (${r.periodLabel})`],
      ['Paid by', `${r.method.replace('_', ' ').toUpperCase()}${r.reference ? ` · ${r.reference}` : ''}${r.gatewayPaymentId ? ` · ${r.gatewayPaymentId}` : ''}`],
    ];
    let y = 128;
    for (const [k, v] of meta) {
      doc.fillColor('#6B7280').text(k, 36, y, { width: 90 });
      doc.fillColor('#111827').text(v, 130, y, { width: W - 94 });
      y += 15;
    }

    y += 8;
    doc.moveTo(36, y).lineTo(36 + W, y).strokeColor('#E5E7EB').stroke();
    y += 8;
    doc.font('Helvetica-Bold').fillColor('#374151').text('Fee head', 36, y).text('Amount', 36, y, { width: W, align: 'right' });
    y += 16;
    doc.font('Helvetica').fillColor('#111827');
    const rows: [string, number][] = [...r.lines.map((l: any) => [l.description, l.amountPaise] as [string, number])];
    if (r.lateFeePaise) rows.push(['Late fee', r.lateFeePaise]);
    if (r.discountPaise) rows.push(['Discount', -r.discountPaise]);
    for (const [d, a] of rows) {
      doc.text(d, 36, y, { width: W - 100 }).text(inr(a), 36, y, { width: W, align: 'right' });
      y += 14;
    }
    y += 4;
    doc.moveTo(36, y).lineTo(36 + W, y).strokeColor('#E5E7EB').stroke();
    y += 10;
    doc.font('Helvetica-Bold').fontSize(11).fillColor(brand).text('Amount received', 36, y).text(inr(r.amountPaise), 36, y, { width: W, align: 'right' });
    y += 18;
    doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#4B5563').text(rupeesInWords(r.amountPaise), 36, y, { width: W });
    y += 18;
    const balance = Math.max(0, r.subtotalPaise + r.lateFeePaise - r.discountPaise - r.paidPaise);
    doc.font('Helvetica').fontSize(9).fillColor('#111827').text(`Invoice balance after all payments: ${inr(balance)}`, 36, y);

    doc.fontSize(7.5).fillColor('#9CA3AF').text(
      `Computer-generated receipt${r.receivedByName ? ` · Collected by ${r.receivedByName}` : ''} · Powered by VidyaOS`,
      36, doc.page.height - 50, { width: W, align: 'center' });
    doc.end();
  });
}

import PDFDocument from 'pdfkit';
import { withHindi } from './pdf.js';

/**
 * The shared look of every printed document (receipt, invoice, report card).
 * Made for school printers: little solid colour, thin rules and light tints, so it
 * stays readable in black and white and does not drink ink.
 */
export const INK = '#111827';
export const MUTED = '#6B7280';
const LINE = '#D9DDE3';

export interface SchoolHead { name: string; address?: string | null; city?: string | null; phone?: string | null; email?: string | null; board?: string | null; brand?: string | null; logo?: Buffer | null }

export const colourOf = (brand: string | null | undefined) => (/^#[0-9a-f]{6}$/i.test(brand ?? '') ? brand! : '#2D5BFF');

/** A light version of a colour (amount = how much of the colour remains). */
export function tint(hex: string, amount: number) {
  const mix = (i: number) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * amount).toString(16).padStart(2, '0');
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

export const money = (paise: number) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const dateText = (d: string | Date) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
export const dateTimeText = (d: string | Date) => `${dateText(d)}, ${new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}`;

/** Writes one line, made smaller if needed so it never wraps or runs into the next column. */
export function line(
  doc: PDFKit.PDFDocument, text: string, x: number, y: number, width: number,
  o: { size?: number; bold?: boolean; color?: string; align?: 'left' | 'right' | 'center' } = {},
) {
  const size = o.size ?? 9;
  doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(o.color ?? INK);
  const natural = doc.widthOfString(text);
  if (natural > width) doc.fontSize(Math.max(5, (size * width) / natural - 0.1));
  doc.text(text, x, y, { width: width + 1, align: o.align ?? 'left', lineBreak: false });
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 3).map((w) => [...w][0]).join('').toUpperCase();

/** School letterhead with the document title on the right. Returns the y below it. */
export function letterhead(doc: PDFKit.PDFDocument, s: SchoolHead, title: string, sub: string, margin: number) {
  const brand = colourOf(s.brand);
  const W = doc.page.width - margin * 2;
  const small = doc.page.width < 500;
  const badge = small ? 36 : 46;
  const right = small ? 112 : 160;
  doc.rect(0, 0, doc.page.width, 5).fill(brand);

  const top = margin - 8;
  let drawn = false;
  if (s.logo) {
    // A picture that cannot be read must not stop a receipt from printing.
    try { doc.image(s.logo, margin, top, { fit: [badge, badge], align: 'center', valign: 'center' }); drawn = true; } catch { /* initials instead */ }
  }
  if (!drawn) {
    doc.circle(margin + badge / 2, top + badge / 2, badge / 2).fill(brand);
    line(doc, initials(s.name), margin + 3, top + badge / 2 - (small ? 5.5 : 7), badge - 6, { size: small ? 11 : 14, bold: true, color: '#FFFFFF', align: 'center' });
  }

  const x = margin + badge + 10;
  const w = W - badge - 10 - right - 8;
  // The school name may need two lines; it is never cut off.
  doc.font('Helvetica-Bold').fontSize(small ? 11 : 15).fillColor(INK);
  let y = top;
  if (/[ऀ-ॿ]/.test(s.name)) {
    line(doc, s.name, x, y, w, { size: small ? 11 : 15, bold: true });
    y += small ? 15 : 20;
  } else {
    doc.text(s.name, x, y, { width: w });
    y = doc.y + 1;
  }
  // Many addresses already name the city.
  const city = s.city && s.address?.toLowerCase().includes(s.city.toLowerCase()) ? null : s.city;
  const details = [[s.address, city].filter(Boolean).join(', '), [s.phone, s.email].filter(Boolean).join('  |  '), s.board ? `Board: ${s.board}` : ''].filter(Boolean);
  for (const d of details) {
    line(doc, d, x, y, w, { size: small ? 7 : 8.5, color: MUTED });
    y += small ? 9.5 : 11.5;
  }

  const rx = margin + W - right;
  line(doc, title, rx, top + 2, right, { size: small ? 11.5 : 16, bold: true, color: brand, align: 'right' });
  line(doc, sub, rx, top + (small ? 18 : 24), right, { size: small ? 8 : 9.5, color: MUTED, align: 'right' });

  const end = Math.max(y, top + badge) + 8;
  doc.moveTo(margin, end).lineTo(margin + W, end).lineWidth(1.2).strokeColor(brand).stroke().lineWidth(1);
  return end + 10;
}

/** Labelled facts in a tinted box, laid out in columns. Returns the y below it. */
export function factBox(doc: PDFKit.PDFDocument, facts: [string, string][], x: number, y: number, width: number, brand: string, columns = 2) {
  const rowH = 26;
  const rows = Math.ceil(facts.length / columns);
  doc.roundedRect(x, y, width, rows * rowH + 8, 6).fillAndStroke(tint(colourOf(brand), 0.06), tint(colourOf(brand), 0.25));
  const colW = (width - 20) / columns;
  facts.forEach(([label, value], i) => {
    const cx = x + 10 + (i % columns) * colW;
    const cy = y + 7 + Math.floor(i / columns) * rowH;
    line(doc, label.toUpperCase(), cx, cy, colW - 8, { size: 6.5, color: MUTED });
    line(doc, value || '-', cx, cy + 9.5, colW - 8, { size: 9.5, bold: true });
  });
  return y + rows * rowH + 8;
}

export interface Column { label: string; width: number; align?: 'left' | 'right' | 'center' }

/**
 * A ruled table with a tinted heading. Widths are shares of the table width.
 * Long tables continue on a new page with the heading repeated. Returns the y below it.
 */
export function table(
  doc: PDFKit.PDFDocument, columns: Column[], rows: string[][], x: number, y: number, width: number,
  o: { brand: string; footer?: string[]; rowHeight?: number; size?: number; bottom?: number; pad?: number },
) {
  const brand = colourOf(o.brand);
  const rowH = o.rowHeight ?? 18;
  const size = o.size ?? 9;
  const pad = o.pad ?? 6;
  const total = columns.reduce((s, c) => s + c.width, 0);
  const widths = columns.map((c) => (c.width / total) * width);
  const limit = () => doc.page.height - (o.bottom ?? 60);

  const draw = (cells: string[], top: number, style: 'head' | 'row' | 'foot', zebra = false) => {
    if (style !== 'row') doc.rect(x, top, width, rowH).fill(tint(brand, style === 'head' ? 0.16 : 0.08));
    else if (zebra) doc.rect(x, top, width, rowH).fill('#F7F8FA');
    let cx = x;
    cells.forEach((cell, i) => {
      line(doc, cell, cx + pad, top + (rowH - size) / 2, widths[i]! - pad * 2, { size: style === 'head' ? size - 1 : size, bold: style !== 'row', align: columns[i]!.align });
      cx += widths[i]!;
    });
    doc.moveTo(x, top + rowH).lineTo(x + width, top + rowH).lineWidth(0.6).strokeColor(LINE).stroke().lineWidth(1);
  };

  const head = () => { draw(columns.map((c) => c.label), y, 'head'); y += rowH; };
  head();
  rows.forEach((cells, i) => {
    if (y + rowH > limit()) { doc.addPage(); y = 48; head(); }
    draw(cells, y, 'row', i % 2 === 1);
    y += rowH;
  });
  if (o.footer) {
    if (y + rowH > limit()) { doc.addPage(); y = 48; head(); }
    draw(o.footer, y, 'foot');
    y += rowH;
  }
  return y;
}

/** A tilted outline stamp such as PAID or OVERDUE. */
export function stamp(doc: PDFKit.PDFDocument, text: string, color: string, x: number, y: number) {
  doc.save().rotate(-12, { origin: [x + 55, y + 15] }).opacity(0.75);
  doc.roundedRect(x, y, 110, 30, 5).lineWidth(2).strokeColor(color).stroke();
  line(doc, text, x + 6, y + 9, 98, { size: 14, bold: true, color, align: 'center' });
  doc.restore().lineWidth(1).opacity(1);
}

/** Signature lines near the bottom of the current page. */
export function signatures(doc: PDFKit.PDFDocument, labels: string[], margin: number, y: number) {
  const W = doc.page.width - margin * 2;
  const slot = W / labels.length;
  const length = Math.min(140, slot - 20);
  labels.forEach((label, i) => {
    // One label sits on the right; several are spread across the page.
    const x = labels.length === 1 ? margin + W - length : margin + i * slot + (slot - length) / 2;
    doc.moveTo(x, y).lineTo(x + length, y).lineWidth(0.8).strokeColor('#9CA3AF').stroke().lineWidth(1);
    line(doc, label, x, y + 4, length, { size: 8, color: MUTED, align: 'center' });
  });
}

/** Builds a document, then adds the footer to every page. */
export function buildPdf(
  options: PDFKit.PDFDocumentOptions,
  draw: (doc: PDFKit.PDFDocument) => void,
  footer: { note: string; margin: number; pageNumbers?: boolean },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = withHindi(new PDFDocument({ ...options, bufferPages: true }));
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      draw(doc);
      const { start, count } = doc.bufferedPageRange();
      for (let i = start; i < start + count; i++) {
        if (!footer.note && !footer.pageNumbers) break;
        doc.switchToPage(i);
        // Writing inside the bottom margin would otherwise start a new page.
        doc.page.margins.bottom = 0;
        const y = doc.page.height - 26;
        const W = doc.page.width - footer.margin * 2;
        doc.moveTo(footer.margin, y - 7).lineTo(footer.margin + W, y - 7).lineWidth(0.6).strokeColor(LINE).stroke().lineWidth(1);
        const numbered = footer.pageNumbers && count > 1;
        line(doc, footer.note, footer.margin, y, numbered ? W - 60 : W, { size: 7, color: MUTED, align: numbered ? 'left' : 'center' });
        if (numbered) line(doc, `Page ${i + 1} of ${count}`, footer.margin + W - 60, y, 60, { size: 7, color: MUTED, align: 'right' });
      }
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

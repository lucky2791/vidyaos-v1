import qrcode from 'qrcode-generator';
import { buildPdf, colourOf, dateText, line, MUTED, type SchoolHead } from '../../core/pdfdesign.js';
import { admitZone, ADMIT_SPOTS, ID_SPOTS, type AdmitDesign, type IdDesign } from './design.js';

export interface CardPerson {
  name: string;
  /** What the QR code holds: the number the office knows the person by. */
  code: string;
  photo: Buffer | null;
  facts: Partial<Record<string, string | null>>;
}

const LABELS: Record<string, string> = {
  class: 'Class', rollNo: 'Roll no.', admissionNo: 'Adm. no.', dob: 'DOB', blood: 'Blood', parent: 'Parent', phone: 'Phone',
  designation: 'Post', role: 'Role', email: 'Email',
};

type Doc = PDFKit.PDFDocument;

/** Opened once and drawn many times, so the file holds one copy. A picture that cannot be read is left out. */
function open(doc: Doc, data: Buffer | null | undefined) {
  if (!data) return null;
  try { return (doc as any).openImage(data); } catch { return null; }
}

function photoBox(doc: Doc, photo: Buffer | null, x: number, y: number, w: number, h: number) {
  const image = open(doc, photo);
  if (image) {
    doc.save().rect(x, y, w, h).clip();
    doc.image(image, x, y, { cover: [w, h], align: 'center', valign: 'center' });
    doc.restore();
    doc.rect(x, y, w, h).lineWidth(0.6).strokeColor(MUTED).stroke().lineWidth(1);
    return;
  }
  // No photograph on record: a box to paste one in.
  doc.rect(x, y, w, h).dash(2, { space: 2 }).strokeColor(MUTED).stroke().undash();
  line(doc, 'Photo', x, y + h / 2 - 4, w, { size: 7, color: MUTED, align: 'center' });
}

function qr(doc: Doc, value: string, x: number, y: number, size: number) {
  const code = qrcode(0, 'M');
  code.addData(value);
  code.make();
  const n = code.getModuleCount();
  const cell = size / n;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (code.isDark(r, c)) doc.rect(x + c * cell, y + r * cell, cell, cell);
  }
  doc.fill('#000000');
}

/** An identity card whose parts the school has placed itself. Each part is kept inside the card. */
function customCard(
  doc: Doc, box: { x: number; y: number; w: number; h: number }, design: IdDesign, school: SchoolHead, heading: string,
  p: CardPerson, logo: unknown, _color: string, fields: readonly string[], headH: number,
) {
  const { x, y, w, h } = box;
  const spot = (k: keyof typeof ID_SPOTS) => design.layout?.[k] ?? ID_SPOTS[k];
  /** Left and top of a part of the given size, pulled back inside the card. */
  const at = (k: keyof typeof ID_SPOTS, pw: number, ph: number): [number, number] => {
    const s = spot(k);
    return [x + Math.min(Math.max(s.x * w, 4), w - pw - 4), y + Math.min(Math.max(s.y * h, 4), h - ph - 4)];
  };
  const facts = fields.filter((f) => f !== 'address').map((f) => [LABELS[f]!, p.facts[f] || '-'] as const);

  if (logo) {
    const [lx, ly] = at('logo', 22, 22);
    doc.circle(lx + 11, ly + 11, 12).fill('#FFFFFF');
    doc.image(logo as any, lx + 1.5, ly + 1.5, { fit: [19, 19], align: 'center', valign: 'center' });
  }
  const [sx, sy] = at('school', 190, 22);
  const onBand = design.template !== 'plain' && design.template !== 'stripe' && sy - y < headH - 6;
  line(doc, school.name, sx, sy, 190, { size: 10, bold: true, color: onBand ? '#FFFFFF' : '#111827' });
  line(doc, heading, sx, sy + 12, 190, { size: 6.5, color: onBand ? '#FFFFFF' : MUTED });
  if (design.photo) {
    const [px, py] = at('photo', 56, 70);
    photoBox(doc, p.photo, px, py, 56, 70);
  }
  const [nx, ny] = at('name', 170, 14);
  line(doc, p.name, nx, ny, Math.min(170, x + w - 6 - nx), { size: 11, bold: true });
  const [fx, fy] = at('facts', 170, Math.max(11, facts.length * 11));
  const fw = Math.min(170, x + w - 6 - fx);
  facts.forEach(([name, value], n) => {
    line(doc, name, fx, fy + n * 11, 40, { size: 7, color: MUTED });
    line(doc, value, fx + 42, fy + n * 11, fw - 42, { size: 8 });
  });
  if (design.qr) {
    const [qx, qy] = at('qr', 32, 32);
    qr(doc, p.code, qx, qy, 32);
  }
  if (fields.includes('address') && p.facts.address) {
    const [ax, ay] = at('address', 150, 10);
    line(doc, p.facts.address, ax, ay, Math.min(150, x + w - 6 - ax), { size: 7, color: MUTED });
  }
  if (design.signLabel) {
    const [gx, gy] = at('sign', 80, 10);
    line(doc, design.signLabel, gx, gy, 80, { size: 7, color: MUTED, align: 'right' });
  }
}

/** Identity cards, eight to an A4 page (nine for the upright layout). */
export function identityPdf(school: SchoolHead, heading: string, design: IdDesign, people: CardPerson[]) {
  const M = 28;
  const gap = 10;
  const upright = design.template === 'portrait' && !design.layout;
  const cols = upright ? 3 : 2;
  const rows = upright ? 3 : 4;
  const color = colourOf(design.color || school.brand);
  const fields: readonly string[] = design.fields;
  return buildPdf({ size: 'A4', margin: M, info: { Title: 'Identity cards', Author: school.name } }, (doc) => {
    const w = (doc.page.width - M * 2 - gap * (cols - 1)) / cols;
    const h = (doc.page.height - M * 2 - gap * (rows - 1)) / rows;
    const logo = design.logo ? open(doc, school.logo) : null;

    people.forEach((p, i) => {
      const at = i % (cols * rows);
      if (i && at === 0) doc.addPage();
      const x = M + (at % cols) * (w + gap);
      const y = M + Math.floor(at / cols) * (h + gap);
      const address = fields.includes('address') ? p.facts.address : null;
      const facts = fields.filter((f) => f !== 'address').map((f) => [LABELS[f]!, p.facts[f] || '-'] as const);

      // The heading: a filled band, a side stripe, or for the plain layout black text only (kind to printers).
      const plain = design.template === 'plain';
      const stripe = design.template === 'stripe';
      const headH = upright ? 38 : 32;
      if (stripe) doc.rect(x, y + 8, 7, h - 16).fill(color);
      else if (!plain) {
        doc.save().roundedRect(x, y, w, h, 8).clip();
        doc.rect(x, y, w, headH).fill(color);
        doc.restore();
      }
      doc.roundedRect(x, y, w, h, 8).lineWidth(1).strokeColor(plain ? '#374151' : color).stroke();
      if (plain) doc.moveTo(x + 8, y + headH).lineTo(x + w - 8, y + headH).lineWidth(0.8).strokeColor('#374151').stroke().lineWidth(1);

      if (design.layout) {
        customCard(doc, { x, y, w, h }, design, school, heading, p, logo, color, fields, headH);
        return;
      }

      const left = x + (stripe ? 14 : 8);
      if (logo) {
        const ly = y + (headH - 22) / 2;
        doc.circle(left + 11, ly + 11, 12).fill('#FFFFFF');
        doc.image(logo, left + 1.5, ly + 1.5, { fit: [19, 19], align: 'center', valign: 'center' });
      }
      const headX = left + (logo ? 26 : 0);
      const headW = x + w - 8 - headX;
      line(doc, school.name, headX, y + (upright ? 10 : 7), headW, { size: upright ? 9 : 10, bold: true, color: plain ? '#111827' : stripe ? color : '#FFFFFF', align: 'center' });
      line(doc, heading, headX, y + (upright ? 24 : 21), headW, { size: 6.5, color: plain || stripe ? MUTED : '#FFFFFF', align: 'center' });

      if (design.signLabel) line(doc, design.signLabel, x + w - 90, y + h - 13, 80, { size: 7, color: MUTED, align: 'right' });

      if (upright) {
        // Everything ticked must fit: the QR code sits beside the photo, not under the details.
        let ty = y + headH + 6;
        if (design.photo) photoBox(doc, p.photo, x + (w - 58) / 2, ty, 58, 70);
        if (design.qr) qr(doc, p.code, design.photo ? x + w - 44 : x + (w - 34) / 2, ty + (design.photo ? 36 : 0), 34);
        ty += design.photo ? 76 : design.qr ? 40 : 4;
        line(doc, p.name, x + 8, ty, w - 16, { size: 10.5, bold: true, align: 'center' });
        ty += 15;
        for (const [name, value] of facts) {
          line(doc, name, left, ty, 40, { size: 7, color: MUTED });
          line(doc, value, left + 42, ty, x + w - 8 - left - 42, { size: 7.5 });
          ty += 10;
        }
        if (address) line(doc, address, x + 8, ty + 2, w - 16, { size: 6.5, color: MUTED, align: 'center' });
        return;
      }

      const top = y + headH + 9;
      if (design.photo) photoBox(doc, p.photo, left + 2, top, 56, 70);
      const tx = left + (design.photo ? 68 : 2);
      const room = x + w - 8 - tx;
      line(doc, p.name, tx, top, room, { size: 11, bold: true });
      facts.forEach(([name, value], n) => {
        line(doc, name, tx, top + 17 + n * 11, 40, { size: 7, color: MUTED });
        line(doc, value, tx + 42, top + 17 + n * 11, room - 42, { size: 8 });
      });
      if (design.qr) qr(doc, p.code, left + 2, y + h - 40, 32);
      const ax = left + 2 + (design.qr ? 40 : 0);
      if (address) line(doc, address, ax, y + h - 27, x + w - 8 - ax, { size: 7, color: plain ? '#111827' : MUTED });
    });
  }, { note: '', margin: M, pageNumbers: false });
}

/** The height the admit card's movable parts are measured against; the table of subjects sits below it. */
export const ADMIT_REF_H = 340;

export interface Paper { subject: string; date: string | null; startTime: string | null; endTime: string | null }

const paperTime = (p: Paper) => [
  p.date ? dateText(`${p.date}T12:00:00+05:30`) : '',
  p.startTime ? `${p.startTime}${p.endTime ? ` - ${p.endTime}` : ''}` : '',
].filter(Boolean).join(', ');

/** Admit cards, one or two to an A4 page. A subject without a date is left blank to write in. */
export function admitPdf(school: SchoolHead, exam: string, design: AdmitDesign, papers: Paper[], students: CardPerson[]) {
  const M = 36;
  const color = colourOf(design.color || school.brand);
  const per = design.perPage;
  return buildPdf({ size: 'A4', margin: M, info: { Title: `Admit cards ${exam}`, Author: school.name } }, (doc) => {
    const W = doc.page.width - M * 2;
    const height = doc.page.height / per;
    const logo = design.logo ? open(doc, school.logo) : null;
    students.forEach((s, i) => {
      const slot = i % per;
      if (i && slot === 0) doc.addPage();
      const top = slot ? height + 14 : M;
      const end = slot * height + height - (per === 1 ? M : 22);
      // Where each part goes: the standard place, or the one the school dragged it to (a fraction of the card).
      const spot = (k: keyof typeof ADMIT_SPOTS) => (design.layout?.[k] ?? ADMIT_SPOTS[k]);
      const put = (k: keyof typeof ADMIT_SPOTS, pw: number, ph: number): [number, number] => {
        const q = spot(k);
        return [M + Math.min(Math.max(q.x * W, 0), W - pw), top + Math.min(Math.max(q.y * ADMIT_REF_H, 0), Math.max(0, admitZone(design.photo) - ph))];
      };
      const [lx, ly] = put('logo', 40, 40);
      if (logo) doc.image(logo, lx, ly, { fit: [40, 40], align: 'center', valign: 'center' });
      const [tx, ty] = put('title', W - 88, 36);
      line(doc, school.name, tx, ty + 2, W - 88, { size: 14, bold: true, color, align: 'center' });
      line(doc, `${design.title} · ${exam}`, tx, ty + 22, W - 88, { size: 10, align: 'center' });
      doc.moveTo(M, top + 44).lineTo(M + W, top + 44).strokeColor(color).stroke();

      const infoW = design.photo ? W - 70 : W;
      const [ix, iy] = put('student', infoW, 36);
      line(doc, s.name, ix, iy, Math.min(infoW, M + W - ix), { size: 12, bold: true });
      line(doc, `Class ${s.facts.class ?? '-'}   Roll ${s.facts.rollNo ?? '-'}   Adm. no. ${s.facts.admissionNo ?? '-'}`, ix, iy + 18, Math.min(infoW, M + W - ix), { size: 9.5 });
      if (design.photo) {
        const [px, py] = put('photo', 56, 68);
        photoBox(doc, s.photo, px, py, 56, 68);
      }

      const signY = end - 26;
      const notesH = design.instructions.length ? 14 + design.instructions.length * 10.5 : 0;
      let y = top + (design.photo ? 126 : 94);
      const row = Math.min(18, (signY - 18 - notesH - y) / Math.max(1, papers.length + 1));
      const size = Math.max(5, Math.min(9.5, row - 3));
      const second = M + W * 0.4;
      const third = M + W * (design.invigilator ? 0.76 : 1);
      line(doc, 'Subject', M, y, W * 0.38, { size: 8, color: MUTED });
      line(doc, 'Date and time', second, y, third - second - 6, { size: 8, color: MUTED });
      if (design.invigilator) line(doc, "Invigilator's sign", third, y, M + W - third, { size: 8, color: MUTED });
      for (const p of papers) {
        y += row;
        line(doc, p.subject, M, y, W * 0.38, { size });
        const when = paperTime(p);
        if (when) line(doc, when, second, y, third - second - 6, { size });
        doc.moveTo(M, y + row - 3).lineTo(M + W, y + row - 3).lineWidth(0.5).strokeColor('#D9DDE3').stroke().lineWidth(1);
      }
      if (notesH) {
        let ny = signY - 12 - notesH;
        line(doc, 'Instructions', M, ny, W, { size: 8.5, bold: true });
        ny += 12;
        design.instructions.forEach((text, n) => { line(doc, `${n + 1}. ${text}`, M, ny, W, { size: 8 }); ny += 10.5; });
      }
      const count = design.signLabels.length;
      design.signLabels.forEach((name, n) => {
        const align = n === count - 1 ? 'right' : n === 0 ? 'left' : 'center';
        line(doc, name, M + n * (W / count), signY, W / count, { size: 8.5, color: MUTED, align });
      });
      if (per === 2 && slot === 0) doc.moveTo(M, height).lineTo(M + W, height).dash(3, { space: 3 }).strokeColor(MUTED).stroke().undash();
    });
  }, { note: '', margin: M, pageNumbers: false });
}

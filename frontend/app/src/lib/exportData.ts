/**
 * Excel (.xlsx) and printable (PDF) copies of a table, made in the browser.
 * The .xlsx writer is deliberately tiny: one sheet, text and numbers, no library.
 * Text is stored as text, so a value starting with "=" is never run as a formula.
 */
export type Cell = string | number | null | undefined;

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (data: Uint8Array) => {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** A zip file without compression, which is all an .xlsx needs. */
function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  const header = (size: number, write: (v: DataView) => void) => {
    const bytes = new Uint8Array(size);
    write(new DataView(bytes.buffer));
    return bytes;
  };
  for (const [name, text] of files) {
    const path = enc.encode(name);
    const data = enc.encode(text);
    const crc = crc32(data);
    const local = header(30, (v) => {
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(12, 0x21, true);
      v.setUint32(14, crc, true); v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, path.length, true);
    });
    directory.push(header(46, (v) => {
      v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); v.setUint16(6, 20, true); v.setUint16(8, 0x0800, true); v.setUint16(14, 0x21, true);
      v.setUint32(16, crc, true); v.setUint32(20, data.length, true); v.setUint32(24, data.length, true); v.setUint16(28, path.length, true); v.setUint32(42, offset, true);
    }), path);
    parts.push(local, path, data);
    offset += local.length + path.length + data.length;
  }
  const dirSize = directory.reduce((s, p) => s + p.length, 0);
  const end = header(22, (v) => {
    v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, dirSize, true); v.setUint32(16, offset, true);
  });
  const all = [...parts, ...directory, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

// Characters that XML 1.0 does not allow are removed.
// Control characters are not allowed inside a spreadsheet file, so they are removed on purpose.
// eslint-disable-next-line no-control-regex
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const column = (i: number): string => (i < 26 ? '' : column(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

export function buildXlsx(sheetName: string, head: string[], rows: Cell[][]) {
  const cell = (v: Cell, r: number, c: number, bold = false) => {
    const ref = `${column(c)}${r}`;
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${bold ? ' s="1"' : ''}><is><t xml:space="preserve">${xml(String(v ?? ''))}</t></is></c>`;
  };
  const row = (cells: Cell[], r: number, bold = false) => `<row r="${r}">${cells.map((v, c) => cell(v, r, c, bold)).join('')}</row>`;
  const widths = head.map((h, c) => Math.min(60, Math.max(h.length, ...rows.slice(0, 200).map((r) => String(r[c] ?? '').length)) + 3));
  const sheet = '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${row(head, 1, true)}${rows.map((r, i) => row(r, i + 2)).join('')}</sheetData></worksheet>`;
  const name = xml(sheetName.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1');
  const ns = 'http://schemas.openxmlformats.org';
  return zip([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="${ns}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', sheet],
  ]);
}

export function saveXlsx(fileName: string, sheetName: string, head: string[], rows: Cell[][]) {
  const blob = new Blob([buildXlsx(sheetName, head, rows)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${fileName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/**
 * Opens a clean printable page of the table; "Save as PDF" in the print dialog makes the PDF.
 * The window must be opened by the click itself, so pass it in when data is loaded first.
 */
export interface PrintHead { name: string; details: string; logo: string | null }

export function printTable(win: Window | null, title: string, subtitle: string, head: string[], rows: Cell[][], school?: PrintHead) {
  if (!win) throw new Error('Allow pop-ups for this site to make a PDF.');
  const doc = win.document;
  doc.title = title;
  const style = doc.createElement('style');
  style.textContent = '@page{size:A4 landscape;margin:12mm}body{font:11px system-ui,sans-serif;color:#111827;margin:16px}h1{font-size:17px;margin:0 0 2px}p{margin:0 0 12px;color:#6b7280}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #d9dde3}th{background:#eef1f8;font-weight:700}tr{break-inside:avoid}td.n{text-align:right;font-variant-numeric:tabular-nums}';
  doc.head.appendChild(style);
  // Built with textContent, so nothing typed into a record can act as HTML.
  const add = <K extends keyof HTMLElementTagNameMap>(parent: Node, tag: K, text?: string) => {
    const el = doc.createElement(tag);
    if (text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
  };
  doc.body.replaceChildren();
  if (school) {
    const top = add(doc.body, 'div');
    top.style.cssText = 'display:flex;align-items:center;gap:12px;border-bottom:2px solid #111827;padding-bottom:8px;margin-bottom:10px';
    if (school.logo) {
      const img = add(top, 'img');
      img.src = school.logo;
      img.alt = '';
      img.style.cssText = 'width:48px;height:48px;object-fit:contain';
    }
    const text = add(top, 'div');
    add(text, 'h1', school.name);
    add(text, 'p', school.details).style.margin = '0';
  }
  add(doc.body, 'h1', title);
  add(doc.body, 'p', subtitle);
  const table = add(doc.body, 'table');
  const headRow = add(add(table, 'thead'), 'tr');
  head.forEach((h) => add(headRow, 'th', h));
  const body = add(table, 'tbody');
  for (const r of rows) {
    const tr = add(body, 'tr');
    r.forEach((v) => {
      const td = add(tr, 'td', typeof v === 'number' ? v.toLocaleString('en-IN') : String(v ?? ''));
      if (typeof v === 'number') td.className = 'n';
    });
  }
  win.focus();
  setTimeout(() => win.print(), 150);
}

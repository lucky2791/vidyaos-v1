import { createRequire } from 'node:module';

/**
 * Hindi (Devanagari) support for PDFKit. The built-in PDF fonts cover Latin only, so
 * strings with Devanagari are split into runs: those runs use Noto Sans Devanagari
 * (OFL licence), everything else keeps the current font. Such a string stays on one
 * line and is made smaller if it does not fit. Other strings are untouched.
 */
const require = createRequire(import.meta.url);
const fontFile = (weight: 400 | 700) => require.resolve(`@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-${weight}-normal.woff`);

const DEVANAGARI = /[ऀ-ॿ]/;
// Devanagari letters and marks plus the joiners used inside words. Spaces stay with the run before them.
const RUNS = /[ऀ-ॿ‌‍]+(?:\s+[ऀ-ॿ‌‍]+)*|[^ऀ-ॿ]+/g;

export function withHindi(doc: PDFKit.PDFDocument) {
  const text = doc.text.bind(doc) as (...args: any[]) => PDFKit.PDFDocument;
  (doc as any).text = (value: unknown, ...rest: any[]) => {
    const str = String(value);
    if (!DEVANAGARI.test(str)) return text(value, ...rest);

    const positioned = typeof rest[0] === 'number';
    const opts: PDFKit.Mixins.TextOptions = (positioned ? rest[2] : rest[0]) ?? {};
    const x: number = positioned ? rest[0] : doc.x;
    const y: number = positioned ? rest[1] : doc.y;
    const width = opts.width ?? doc.page.width - doc.page.margins.right - x;
    const latin: string = (doc as any)._font.name;
    const hindi = fontFile(latin.includes('Bold') ? 700 : 400);
    const size: number = (doc as any)._fontSize;
    const runs = str.replace(/\n/g, ' ').match(RUNS)!.map((run) => ({ run, font: DEVANAGARI.test(run) ? hindi : latin }));

    const widthAt = (s: number) => runs.reduce((sum, r) => sum + doc.font(r.font).fontSize(s).widthOfString(r.run), 0);
    const full = widthAt(size);
    const fitted = full > width ? (size * width) / full : size;
    const total = widthAt(fitted);
    let cursor = x + (opts.align === 'right' ? width - total : opts.align === 'center' ? (width - total) / 2 : 0);
    const lineHeight = doc.font(latin).fontSize(size).currentLineHeight(true);
    doc.font(latin).fontSize(size);
    // Both fonts sit on the baseline the Latin font would use for this y.
    const baseline = y + ((doc as any)._font.ascender / 1000) * size;
    for (const r of runs) {
      doc.font(r.font).fontSize(fitted);
      const w = doc.widthOfString(r.run);
      text(r.run, cursor, baseline, { lineBreak: false, baseline: 'alphabetic' } as any);
      cursor += w;
    }
    doc.font(latin).fontSize(size);
    doc.x = x;
    doc.y = y + lineHeight;
    return doc;
  };
  return doc;
}

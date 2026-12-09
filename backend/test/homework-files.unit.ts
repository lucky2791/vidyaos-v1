import { describe, expect, it } from 'vitest';
import { cleanName, dueNote, readAttachment } from '../src/modules/homework/homework.files.js';

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]);
const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(40)]);
const url = (mime: string, b: Buffer) => `data:${mime};base64,${b.toString('base64')}`;

describe('homework attachments', () => {
  it('accepts a PNG, a JPEG and a PDF and names them by what they are', () => {
    expect(readAttachment('worksheet.PNG', url('image/png', png)).mime).toBe('image/png');
    expect(readAttachment('board', url('image/jpeg', jpg))).toMatchObject({ mime: 'image/jpeg', name: 'board.jpg' });
    expect(readAttachment('Chapter 4.pdf', url('application/pdf', pdf))).toMatchObject({ mime: 'application/pdf', name: 'Chapter 4.pdf' });
  });
  it('reads the type from the file, not from the request', () => {
    // A PDF sent as if it were a PNG is kept as the PDF it is.
    expect(readAttachment('a.png', url('image/png', pdf))).toMatchObject({ mime: 'application/pdf', name: 'a.pdf' });
    expect(() => readAttachment('a.png', url('image/png', Buffer.from('MZ not a picture')))).toThrow(/not a PNG, JPEG or PDF/);
    expect(() => readAttachment('a.pdf', url('application/pdf', Buffer.from('<html><script>alert(1)</script></html>')))).toThrow();
  });
  it('refuses pages, scripts, pictures with scripts and anything over 2 MB', () => {
    expect(() => readAttachment('a.svg', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toThrow(/PNG or JPEG picture, or a PDF/);
    expect(() => readAttachment('a.html', 'data:text/html;base64,PGgxPg==')).toThrow();
    expect(() => readAttachment('big.pdf', url('application/pdf', Buffer.concat([pdf, Buffer.alloc(2 * 1024 * 1024)])))).toThrow(/larger than 2 MB/);
    expect(() => readAttachment('empty', 'data:image/png;base64,')).toThrow();
  });
  it('makes a safe file name', () => {
    expect(cleanName('../../etc/passwd', 'pdf')).toBe('etc passwd.pdf');
    expect(cleanName('x".pdf\r\nSet-Cookie: a=b', 'pdf')).not.toMatch(/["\r\n]/);
    expect(cleanName('   ', 'jpg')).toBe('file.jpg');
    expect(cleanName('गणित अभ्यास.pdf', 'pdf')).toBe('गणित अभ्यास.pdf');
  });
});

describe('due date note', () => {
  it('flags a Sunday and a holiday, but not a school day', () => {
    expect(dueNote('2026-12-13', [])).toMatch(/Sunday/); // 13 Dec 2026 is a Sunday
    expect(dueNote('2026-12-14', [])).toBeNull();
    expect(dueNote('2026-12-14', [{ date: '2026-12-14', name: 'Diwali' }])).toMatch(/holiday \(Diwali\)/);
  });
});

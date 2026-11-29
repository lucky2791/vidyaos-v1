import PDFDocument from 'pdfkit';
import { afterAll, describe, expect, it } from 'vitest';
import { withHindi } from '../src/core/pdf.js';
import { call, closeApp, login, parentLogin } from './helpers.js';

const render = (draw: (doc: PDFKit.PDFDocument) => void) => new Promise<string>((resolve, reject) => {
  const doc = withHindi(new PDFDocument({ compress: false }));
  const chunks: Buffer[] = [];
  doc.on('data', (c) => chunks.push(c));
  doc.on('end', () => resolve(Buffer.concat(chunks).toString('latin1')));
  doc.on('error', reject);
  draw(doc);
  doc.end();
});

describe('Hindi text in PDFs', () => {
  it('embeds the Devanagari font only when Hindi is written', async () => {
    expect(await render((d) => { d.text('Aarav Maurya'); })).not.toContain('NotoSansDevanagari');
    const hindi = await render((d) => { d.font('Helvetica-Bold').text('काशी विद्या पीठ Public School', 40, 40, { width: 300, align: 'right' }); d.text('अगली पंक्ति'); });
    expect(hindi).toContain('NotoSansDevanagari');
  });
});

describe('approvals for owner and principal', () => {
  afterAll(closeApp);

  it('lists pending work for managers only, per school', async () => {
    const admin = await login('admin@kvp.school');
    const teacher = await login('teacher@kvp.school');
    const parent = await parentLogin();
    const child = (await call(parent, 'GET', '/api/parent/home')).body.children[1];
    const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    const made = await call(parent, 'POST', `/api/parent/children/${child.id}/leaves`, { fromDate: day, toDate: day, reason: 'Approvals test' });
    expect(made.status).toBe(201);

    const mine = await call(admin, 'GET', '/api/approvals');
    expect(mine.status).toBe(200);
    expect(mine.body.leaves.some((l: any) => l.id === made.body.id && l.type === 'student')).toBe(true);
    expect(mine.body.leaveTotal).toBeGreaterThanOrEqual(1);
    expect((await call(teacher, 'GET', '/api/approvals')).status).toBe(403);
    expect((await call(parent, 'GET', '/api/approvals')).status).toBe(403);
    const other = await call(await login('admin@gvc.school'), 'GET', '/api/approvals');
    expect(other.body.leaves.some((l: any) => l.id === made.body.id)).toBe(false);
  });
});

import type { Tx } from '../../core/db.js';
import { buildPdf, dateText, factBox, letterhead, line, money, MUTED, signatures, table } from '../../core/pdfdesign.js';
import { todayIn } from '../../core/util.js';
import { rupeesInWords } from '../fees/fees.domain.js';
import { and, eq, like, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { platformInvoices, platformSettings, schools } from '../../db/schema.js';

/**
 * Tax invoices for what schools pay Ethersoftex for their plan. One is issued at
 * payment time, and only once the company's GSTIN is entered. Have a chartered
 * accountant check the format, the SAC code and the tax split before relying on it.
 */
export const SELLER_KEYS = ['name', 'gstin', 'address', 'state', 'sac'] as const;
export type Seller = Record<(typeof SELLER_KEYS)[number], string>;

export async function sellerProfile(tx: Tx): Promise<Seller> {
  const rows = await orm(tx).select({ key: platformSettings.key, value: platformSettings.value }).from(platformSettings).where(like(platformSettings.key, 'billing.seller_%'));
  const saved = new Map(rows.map((r) => [r.key.slice('billing.seller_'.length), r.value]));
  return Object.fromEntries(SELLER_KEYS.map((k) => [k, saved.get(k) ?? ''])) as Seller;
}

export interface InvoiceData {
  seller: Seller;
  buyer: { name: string; address: string; city: string; state: string };
  description: string;
  basePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalPaise: number;
  gstPercent: number; paymentId: string; test: boolean;
}

/** Within the seller's state the tax is split into CGST and SGST; otherwise it is IGST. */
export function splitTax(gstPaise: number, sellerState: string, buyerState: string) {
  const same = sellerState.trim().toLowerCase() === buyerState.trim().toLowerCase() && !!sellerState.trim();
  const half = Math.floor(gstPaise / 2);
  return same ? { cgstPaise: half, sgstPaise: gstPaise - half, igstPaise: 0 } : { cgstPaise: 0, sgstPaise: 0, igstPaise: gstPaise };
}

/** Gap-free numbers per financial year, at most 16 characters: VOS/26-27/00001. Needs platform scope. */
async function nextNumber(tx: Tx, today: string) {
  const start = Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const year = `${String(start % 100).padStart(2, '0')}-${String((start + 1) % 100).padStart(2, '0')}`;
  const [row] = await orm(tx).insert(platformSettings).values({ key: `billing.invoice_seq_${year}`, value: '1' })
    .onConflictDoUpdate({ target: platformSettings.key, set: { value: sql`(${platformSettings.value}::int + 1)::text`, updatedAt: sql`now()` } })
    .returning({ value: platformSettings.value });
  return `VOS/${year}/${row!.value.padStart(5, '0')}`;
}

export async function issueInvoice(tx: Tx, p: {
  schoolId: string; source: 'signup' | 'renewal'; sourceId: string; description: string; basePaise: number; gstPaise: number; paymentId: string; test: boolean;
}) {
  const seller = await sellerProfile(tx);
  if (!seller.gstin || !seller.name || p.basePaise <= 0) return null;
  const q = orm(tx);
  const [done] = await q.select({ id: platformInvoices.id }).from(platformInvoices).where(and(eq(platformInvoices.source, p.source), eq(platformInvoices.sourceId, p.sourceId)));
  if (done) return null;
  const [school] = await q.select({ name: schools.name, address: schools.address, city: schools.city, state: schools.state }).from(schools).where(eq(schools.id, p.schoolId));
  const buyer = { name: school!.name, address: school!.address ?? '', city: school!.city ?? '', state: school!.state ?? '' };
  const data: InvoiceData = {
    seller, buyer, description: p.description,
    basePaise: p.basePaise, ...splitTax(p.gstPaise, seller.state, buyer.state), totalPaise: p.basePaise + p.gstPaise,
    gstPercent: Math.round((p.gstPaise * 1000) / p.basePaise) / 10, paymentId: p.paymentId, test: p.test,
  };
  const today = todayIn('Asia/Kolkata');
  const number = await nextNumber(tx, today);
  await q.insert(platformInvoices).values({ schoolId: p.schoolId, number, source: p.source, sourceId: p.sourceId, issuedOn: today, data });
  return number;
}

export function renderTaxInvoice(inv: { number: string; issuedOn: string; data: InvoiceData }): Promise<Buffer> {
  const M = 44;
  const color = '#2D5BFF';
  const d = inv.data;
  return buildPdf({ size: 'A4', margin: M, info: { Title: `Tax invoice ${inv.number}`, Author: d.seller.name } }, (doc) => {
    const W = doc.page.width - M * 2;
    let y = letterhead(doc, { name: d.seller.name, address: d.seller.address, city: d.seller.state, brand: color }, d.test ? 'TEST INVOICE' : 'TAX INVOICE', inv.number, M);
    y = factBox(doc, [
      ['Supplier GSTIN', d.seller.gstin], ['Invoice date', dateText(inv.issuedOn)], ['Place of supply', d.buyer.state || '-'],
      ['Billed to', d.buyer.name], ['Address', [d.buyer.address, d.buyer.city].filter(Boolean).join(', ') || '-'], ['Payment reference', d.paymentId],
    ], M, y, W, color, 3) + 14;
    y = table(doc, [{ label: 'Description', width: 55 }, { label: 'SAC', width: 15 }, { label: 'Amount (Rs.)', width: 30, align: 'right' }],
      [[d.description, d.seller.sac || '-', money(d.basePaise)]], M, y, W, { brand: color, rowHeight: 22, size: 10, bottom: 250 }) + 10;
    const rows: [string, number][] = [['Taxable value', d.basePaise]];
    if (d.igstPaise) rows.push([`IGST ${d.gstPercent}%`, d.igstPaise]);
    else rows.push([`CGST ${d.gstPercent / 2}%`, d.cgstPaise], [`SGST ${d.gstPercent / 2}%`, d.sgstPaise]);
    rows.push(['Total', d.totalPaise]);
    for (const [label, paise] of rows) {
      const bold = label === 'Total';
      line(doc, label, M + W - 230, y + 3, 110, { size: 10, bold, color: bold ? undefined : MUTED });
      line(doc, money(paise), M + W - 120, y + 3, 112, { size: 10, bold, align: 'right' });
      y += 17;
    }
    line(doc, `In words: ${rupeesInWords(d.totalPaise)}`, M, y + 8, W, { size: 9, color: MUTED });
    line(doc, d.test ? 'Paid with the test gateway: no money moved.' : 'Paid. Tax is not payable on reverse charge.', M, y + 24, W, { size: 9, color: MUTED });
    signatures(doc, [`For ${d.seller.name}`], M, doc.page.height - 74);
  }, { note: 'Computer-generated invoice', margin: M, pageNumbers: false });
}

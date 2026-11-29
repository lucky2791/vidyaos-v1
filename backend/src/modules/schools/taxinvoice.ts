import type { Tx } from '../../core/db.js';
import { buildPdf, dateText, factBox, letterhead, line, money, MUTED, signatures, table } from '../../core/pdfdesign.js';
import { todayIn } from '../../core/util.js';
import { rupeesInWords } from '../fees/fees.domain.js';

/**
 * Tax invoices for what schools pay Ethersoftex for their plan. One is issued at
 * payment time, and only once the company's GSTIN is entered. Have a chartered
 * accountant check the format, the SAC code and the tax split before relying on it.
 */
export const SELLER_KEYS = ['name', 'gstin', 'address', 'state', 'sac'] as const;
export type Seller = Record<(typeof SELLER_KEYS)[number], string>;

export async function sellerProfile(tx: Tx): Promise<Seller> {
  const rows = await tx<{ key: string; value: string }[]>`select key, value from platform_settings where key like 'billing.seller_%'`;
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
  const [row] = await tx<{ value: string }[]>`insert into platform_settings (key, value) values (${`billing.invoice_seq_${year}`}, '1')
    on conflict (key) do update set value = (platform_settings.value::int + 1)::text, updated_at = now() returning value`;
  return `VOS/${year}/${row!.value.padStart(5, '0')}`;
}

export async function issueInvoice(tx: Tx, p: {
  schoolId: string; source: 'signup' | 'renewal'; sourceId: string; description: string; basePaise: number; gstPaise: number; paymentId: string; test: boolean;
}) {
  const seller = await sellerProfile(tx);
  if (!seller.gstin || !seller.name || p.basePaise <= 0) return null;
  const [done] = await tx`select 1 from platform_invoices where source = ${p.source} and source_id = ${p.sourceId}`;
  if (done) return null;
  const [school] = await tx<{ name: string; address: string | null; city: string | null; state: string | null }[]>`select name, address, city, state from schools where id = ${p.schoolId}`;
  const buyer = { name: school!.name, address: school!.address ?? '', city: school!.city ?? '', state: school!.state ?? '' };
  const data: InvoiceData = {
    seller, buyer, description: p.description,
    basePaise: p.basePaise, ...splitTax(p.gstPaise, seller.state, buyer.state), totalPaise: p.basePaise + p.gstPaise,
    gstPercent: Math.round((p.gstPaise * 1000) / p.basePaise) / 10, paymentId: p.paymentId, test: p.test,
  };
  const today = todayIn('Asia/Kolkata');
  const number = await nextNumber(tx, today);
  await tx`insert into platform_invoices (school_id, number, source, source_id, issued_on, data)
    values (${p.schoolId}, ${number}, ${p.source}, ${p.sourceId}, ${today}, ${tx.json(data as any)})`;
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

/** Pure fee rules — no database, easy to unit test. All amounts in paise. */

export interface InvoiceMoney {
  subtotalPaise: number;
  lateFeePaise: number;
  discountPaise: number;
  paidPaise: number;
}

export const totalOf = (i: Omit<InvoiceMoney, 'paidPaise'>) => i.subtotalPaise + i.lateFeePaise - i.discountPaise;
export const balanceOf = (i: InvoiceMoney) => Math.max(0, totalOf(i) - i.paidPaise);

export type InvoiceStatus = 'due' | 'partial' | 'paid' | 'overdue' | 'cancelled';

/** Status from money + dates. `overdueFrom` = due date + grace days. */
export function statusOf(i: InvoiceMoney, today: string, overdueFrom: string): InvoiceStatus {
  if (balanceOf(i) === 0) return 'paid';
  if (today > overdueFrom) return 'overdue';
  return i.paidPaise > 0 ? 'partial' : 'due';
}

/** Late fee from school settings: flat rupees or percent of subtotal. */
export function lateFeeFor(subtotalPaise: number, type: 'none' | 'flat' | 'percent', value: number): number {
  if (type === 'none' || value <= 0) return 0;
  if (type === 'flat') return Math.round(value * 100);
  return Math.round((subtotalPaise * value) / 100);
}

/** Which fee heads are billed in a given month (1–12) of the academic year that starts in `startMonth`. */
export function headsDueInMonth(frequency: 'monthly' | 'quarterly' | 'annual' | 'one_time', month: number, startMonth = 4): boolean {
  const offset = (month - startMonth + 12) % 12;
  switch (frequency) {
    case 'monthly': return true;
    case 'quarterly': return offset % 3 === 0;
    case 'annual': return offset === 0;
    case 'one_time': return false;
  }
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigits(n: number) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`;
}
function threeDigits(n: number) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', r ? twoDigits(r) : ''].filter(Boolean).join(' ');
}

/** Indian numbering in words: 125050 → "One Lakh Twenty Five Thousand Fifty". */
export function rupeesInWords(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  if (rupees === 0 && p === 0) return 'Zero Rupees Only';
  const parts: string[] = [];
  const crore = Math.floor(rupees / 1e7);
  const lakh = Math.floor((rupees % 1e7) / 1e5);
  const thousand = Math.floor((rupees % 1e5) / 1e3);
  const rest = rupees % 1000;
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));
  let words = parts.length ? `${parts.join(' ')} Rupees` : '';
  if (p) words += `${words ? ' and ' : ''}${twoDigits(p)} Paise`;
  return `${words} Only`;
}

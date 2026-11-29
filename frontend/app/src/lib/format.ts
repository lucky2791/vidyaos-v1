/** Display helpers. All money from the API is in paise. */

export const inr = (paise: number | null | undefined, opts: { decimals?: boolean } = {}) => {
  const v = (paise ?? 0) / 100;
  return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: opts.decimals ? 2 : 0, maximumFractionDigits: opts.decimals ? 2 : 0 });
};

/** ₹12.4L / ₹3.2Cr style for KPI tiles. */
export const inrShort = (paise: number | null | undefined) => {
  const v = (paise ?? 0) / 100;
  if (v >= 1e7) return `₹${(v / 1e7).toFixed(2)}Cr`;
  if (v >= 1e5) return `₹${(v / 1e5).toFixed(1)}L`;
  if (v >= 1e3) return `₹${(v / 1e3).toFixed(1)}K`;
  return `₹${Math.round(v)}`;
};

const D = (s: string) => (s.length === 10 ? new Date(`${s}T00:00:00`) : new Date(s));

export const fmtDate = (s: string | null | undefined, style: 'short' | 'medium' | 'long' = 'medium') => {
  if (!s) return '—';
  const opts: Intl.DateTimeFormatOptions =
    style === 'short' ? { day: 'numeric', month: 'short' } : style === 'long' ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short', year: 'numeric' };
  return D(s).toLocaleDateString('en-IN', opts);
};

export const fmtDateTime = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';

export const fmtTime = (s: string | null | undefined) => (s ? new Date(s).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '—');

export function timeAgo(s: string | null | undefined) {
  if (!s) return '—';
  const diff = (Date.now() - new Date(s).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)}d ago`;
  return fmtDate(s);
}

export const initials = (name: string) =>
  name.replace(/^(Mr\.|Ms\.|Mrs\.|Dr\.|Sister)\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');

export const fullName = (p: { firstName?: string; lastName?: string } | null | undefined) => `${p?.firstName ?? ''} ${p?.lastName ?? ''}`.trim();

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Number(v).toFixed(v % 1 === 0 ? 0 : 1)}%`);

export const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const STATUS_LABEL: Record<string, string> = { P: 'Present', A: 'Absent', L: 'Late', H: 'Half day' };

export const INVOICE_TONE: Record<string, string> = { paid: 'ok', due: 'info', partial: 'warn', overdue: 'bad', cancelled: '' };

export const METHOD_LABEL: Record<string, string> = {
  upi: 'UPI', card: 'Card', netbanking: 'Net banking', cash: 'Cash', cheque: 'Cheque', bank_transfer: 'Bank transfer',
};

export const gradeLabel = (g: number) => (g === -2 ? 'Nursery' : g === -1 ? 'LKG' : g === 0 ? 'UKG' : `Class ${g}`);

export function rupeesToPaise(v: string | number) {
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[,₹\s]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

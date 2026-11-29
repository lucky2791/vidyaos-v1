import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import type { Tx } from './db.js';

// ── Pagination ────────────────────────────────────────────────────────────────
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
});
export type PageQuery = z.infer<typeof pageQuery>;

export const paged = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item), total: z.number(), page: z.number(), pageSize: z.number() });

export function offsetOf(q: PageQuery) {
  return (q.page - 1) * q.pageSize;
}

// ── Dates (school time zone) ──────────────────────────────────────────────────
/** 'YYYY-MM-DD' for "today" in the given IANA time zone. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Query-string boolean: only "true"/"1" are true (z.coerce.boolean would treat "false" as true). */
export const boolQuery = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

// ── Money ─────────────────────────────────────────────────────────────────────
export const rupeesToPaise = (r: number) => Math.round(r * 100);
export const formatINR = (paise: number) =>
  '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

// ── CSV ───────────────────────────────────────────────────────────────────────
export function toCsv(rows: Record<string, unknown>[], columns: { key: string; label: string }[]): string {
  const esc = (v: unknown) => {
    let s = v === null || v === undefined ? '' : String(v);
    // A spreadsheet runs a cell that starts like this as a formula. Plain numbers are left alone.
    if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = columns.map((c) => esc(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => esc(r[c.key])).join(',')).join('\r\n');
  return '﻿' + head + '\r\n' + body + '\r\n';
}

/** Small RFC-4180 CSV parser (quotes, escaped quotes, CRLF). Returns objects keyed by header. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  const [header, ...data] = rows;
  if (!header) return [];
  const keys = header.map((h) => h.trim());
  return data.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

// ── Audit & outbox ────────────────────────────────────────────────────────────
export async function audit(
  tx: Tx,
  req: FastifyRequest | null,
  e: { schoolId: string | null; userId: string | null; action: string; entity: string; entityId?: string | null; meta?: Record<string, unknown> },
) {
  await tx`
    insert into audit_log (school_id, user_id, action, entity, entity_id, meta, ip)
    values (${e.schoolId}, ${e.userId}, ${e.action}, ${e.entity}, ${e.entityId ?? null},
            ${tx.json((e.meta ?? {}) as any)}, ${req?.ip ?? null})`;
}

/** Queues a background job. It runs after the surrounding transaction commits. */
export async function enqueue(tx: Tx, schoolId: string | null, kind: string, payload: Record<string, unknown>, runAfter?: Date) {
  await tx`insert into outbox (school_id, kind, payload, run_after)
           values (${schoolId}, ${kind}, ${tx.json(payload as any)}, ${runAfter ?? new Date()})`;
}

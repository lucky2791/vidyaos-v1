import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown, Columns3, Download, FileSpreadsheet, Printer, X } from 'lucide-react';
import { useClickOutside } from '@/lib/hooks';
import { printTable, saveXlsx, type Cell } from '@/lib/exportData';
import { Button, useToast } from '@/ui';
import { useAuth } from '@/lib/auth';
import { useSchoolLogo } from '@/lib/logo';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Plain value for Excel/PDF. Columns without it are left out of exports. */
  value?: (row: T) => Cell;
  align?: 'right';
  /** Sort in the browser (only for tables that hold all their rows). */
  sortBy?: (row: T) => string | number;
  /** Sort on the server: the value to send for this column. */
  serverSort?: string;
  /** Always shown; cannot be hidden. */
  required?: boolean;
  hidden?: boolean;
}

interface Props<T> {
  /** Names the table: column choices are remembered under it. */
  id: string;
  title: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** Current server-side sort and how to change it. */
  serverSort?: { value: string; onChange: (v: string) => void };
  /**
   * Excel/PDF export. Leave it out when the person may not export this data.
   * `all` loads every row that matches the filters (for paged lists).
   */
  exportable?: { fileName: string; all?: () => Promise<T[]> };
  footer?: ReactNode;
}

const storeKey = (id: string) => `vos.columns.${id}`;
const readHidden = (id: string): string[] | null => {
  try { return JSON.parse(localStorage.getItem(storeKey(id)) ?? 'null'); } catch { return null; }
};

/** The standard list: sticky heading, sorting, column choice, row selection and export. */
export function DataTable<T>({ id, title, columns, rows, rowKey, onRowClick, serverSort, exportable, footer }: Props<T>) {
  const toast = useToast();
  const { me } = useAuth();
  const logo = useSchoolLogo();
  const [hidden, setHidden] = useState<string[]>(() => readHidden(id) ?? columns.filter((c) => c.hidden).map((c) => c.key));
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<'columns' | 'export' | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useClickOutside<HTMLDivElement>(() => setMenu(null));

  const shown = columns.filter((c) => c.required || !hidden.includes(c.key));
  const sorted = useMemo(() => {
    const col = sort && columns.find((c) => c.key === sort.key);
    if (!col?.sortBy) return rows;
    const by = col.sortBy;
    return [...rows].sort((a, b) => {
      const x = by(a);
      const y = by(b);
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en-IN', { numeric: true })) * sort!.dir;
    });
  }, [rows, sort, columns]);
  const selected = sorted.filter((r) => picked.has(rowKey(r)));

  const toggleColumn = (key: string) => {
    const next = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
    setHidden(next);
    try { localStorage.setItem(storeKey(id), JSON.stringify(next)); } catch { /* kept for this visit only */ }
  };
  const toggleRow = (key: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(key)) n.add(key); return n; });
  const allOnPage = sorted.length > 0 && selected.length === sorted.length;

  const run = async (kind: 'excel' | 'pdf', onlySelected: boolean) => {
    setMenu(null);
    // Opened before loading, or the browser would block it as a pop-up.
    const win = kind === 'pdf' ? window.open('', '_blank') : null;
    setBusy(true);
    try {
      const list = onlySelected ? selected : exportable!.all ? await exportable!.all() : sorted;
      const cols = shown.filter((c) => c.value);
      const head = cols.map((c) => c.header);
      const data = list.map((r) => cols.map((c) => c.value!(r)));
      if (kind === 'excel') saveXlsx(exportable!.fileName, title, head, data);
      else printTable(win, title, `${list.length.toLocaleString('en-IN')} rows · ${new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`, head, data, me?.school ? { name: me.school.name, details: [me.school.address, me.school.city, me.school.phone, me.school.email].filter(Boolean).join('  ·  '), logo } : undefined);
      if (kind === 'excel') toast.ok(`${list.length.toLocaleString('en-IN')} rows saved to Excel`);
    } catch (e) {
      win?.close();
      toast.error(e instanceof Error ? e.message : e);
    }
    setBusy(false);
  };

  return (
    <>
      <div className={`dt-bar ${selected.length ? 'selecting' : ''}`}>
        {selected.length ? (
          <div className="row-wrap">
            <b>{selected.length} selected</b>
            {exportable && <>
              <Button size="sm" icon={<FileSpreadsheet />} onClick={() => run('excel', true)}>Excel (selected)</Button>
              <Button size="sm" icon={<Printer />} onClick={() => run('pdf', true)}>PDF (selected)</Button>
            </>}
            <Button size="sm" variant="ghost" icon={<X />} onClick={() => setPicked(new Set())}>Clear</Button>
          </div>
        ) : <span>{exportable ? 'Select rows to export just those.' : ' '}</span>}
        <div className="row" ref={ref}>
          <div className="dt-menu">
            <Button size="sm" variant="ghost" icon={<Columns3 />} aria-haspopup="true" aria-expanded={menu === 'columns'} onClick={() => setMenu(menu === 'columns' ? null : 'columns')}>Columns</Button>
            {menu === 'columns' && (
              <div className="menu">
                <div className="menu-title">Show columns</div>
                {columns.filter((c) => !c.required).map((c) => (
                  <label key={c.key}><input type="checkbox" checked={!hidden.includes(c.key)} onChange={() => toggleColumn(c.key)} />{c.header}</label>
                ))}
              </div>
            )}
          </div>
          {exportable && (
            <div className="dt-menu">
              <Button size="sm" icon={<Download />} loading={busy} aria-haspopup="menu" aria-expanded={menu === 'export'} onClick={() => setMenu(menu === 'export' ? null : 'export')}>Export</Button>
              {menu === 'export' && (
                <div className="menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => run('excel', false)}><FileSpreadsheet />Excel (.xlsx)</button>
                  <button type="button" role="menuitem" onClick={() => run('pdf', false)}><Printer />PDF / print</button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="table-wrap dt-scroll">
        <table className="table" aria-label={title}>
          <thead>
            <tr>
              {exportable && (
                <th className="t-check"><input type="checkbox" aria-label="Select all rows on this page" checked={allOnPage} onChange={() => setPicked(allOnPage ? new Set() : new Set(sorted.map(rowKey)))} /></th>
              )}
              {shown.map((c) => {
                const server = c.serverSort && serverSort;
                const active = server ? serverSort.value === c.serverSort : sort?.key === c.key;
                const direction = !active ? undefined : server || sort?.dir === 1 ? 'ascending' : 'descending';
                const Icon = direction === 'ascending' ? ArrowUp : direction === 'descending' ? ArrowDown : ChevronsUpDown;
                const onSort = server ? () => serverSort.onChange(c.serverSort!)
                  : c.sortBy ? () => setSort((s) => (s?.key !== c.key ? { key: c.key, dir: 1 } : s.dir === 1 ? { key: c.key, dir: -1 } : null))
                  : null;
                return (
                  <th key={c.key} className={c.align === 'right' ? 't-right' : ''} aria-sort={direction}>
                    {onSort ? <button type="button" onClick={onSort}>{c.header}<Icon /></button> : c.header}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const key = rowKey(r);
              return (
                <tr key={key} className={`${onRowClick ? 'clickable' : ''} ${picked.has(key) ? 'selected' : ''}`} onClick={onRowClick ? () => onRowClick(r) : undefined}>
                  {exportable && (
                    <td className="t-check" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label="Select row" checked={picked.has(key)} onChange={() => toggleRow(key)} /></td>
                  )}
                  {shown.map((c) => <td key={c.key} className={c.align === 'right' ? 't-right num' : ''}>{c.cell(r)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {footer}
    </>
  );
}

/** Every page of a paged endpoint, for exports. Stops at 10,000 rows. */
export async function allPages<T>(load: (page: number, pageSize: number) => Promise<{ items: T[]; total: number }>) {
  const out: T[] = [];
  for (let page = 1; page <= 50; page++) {
    const r = await load(page, 200);
    out.push(...r.items);
    if (out.length >= r.total || r.items.length === 0) break;
  }
  return out;
}

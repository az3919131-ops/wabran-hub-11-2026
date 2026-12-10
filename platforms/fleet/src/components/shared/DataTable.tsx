import { ArrowDown, ArrowUp, ChevronsUpDown, Download, FileText, Printer } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLang } from '../../i18n';
import { exportCsv, exportXlsx, printReport } from '../../lib/export';
import { Button, Empty } from '../ui/ui';

export interface Col<T> {
  key: string;
  header: string;
  render?: (row: T) => ReactNode;
  /** plain value used for sorting and for Excel/CSV/PDF export */
  value: (row: T) => string | number | null | undefined;
  sortable?: boolean;
  className?: string;
  /** hide in exports (e.g. action columns) */
  noExport?: boolean;
  hideOnMobile?: boolean;
  /** per-column filter in a second header row: free text or a list of the distinct values */
  filter?: 'text' | 'select';
  /** text shown in the select filter for a raw value */
  filterLabel?: (v: string) => string;
}

interface Props<T> {
  columns: Col<T>[];
  rows: T[];
  rowKey: (r: T) => string;
  onRowClick?: (r: T) => void;
  pageSize?: number;
  exportName?: string;
  title?: string;
  filtersNote?: string;
  empty?: ReactNode;
  toolbar?: ReactNode;
  rowClass?: (r: T) => string | undefined;
  /** called with the rows left after the column filters (for summaries / exports outside the table) */
  onFiltered?: (rows: T[]) => void;
  /** extra export buttons rendered next to Excel / CSV / PDF; receive the visible rows */
  extraExports?: (rows: T[]) => ReactNode;
  /** false hides Excel / CSV / PDF (permission export_reports) */
  canExport?: boolean;
}

export function DataTable<T>({ columns, rows: allRows, rowKey, onRowClick, pageSize = 25, exportName = 'export', title, filtersNote, empty, toolbar, rowClass, onFiltered, extraExports, canExport = true }: Props<T>) {
  const { tr, dir, num } = useLang();
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(0);
  const [cf, setCf] = useState<Record<string, string>>({});
  const hasColFilters = columns.some((c) => c.filter);
  const norm = (x: unknown) => String(x ?? '').toLowerCase().normalize('NFKD');
  const rows = useMemo(() => {
    const act = Object.entries(cf).filter(([, v]) => v !== '');
    if (!act.length) return allRows;
    return allRows.filter((r) =>
      act.every(([k, v]) => {
        const c = columns.find((x) => x.key === k);
        if (!c) return true;
        const val = c.value(r);
        return c.filter === 'select' ? String(val ?? '') === v : norm(val).includes(norm(v));
      }),
    );
  }, [allRows, cf, columns]);
  useEffect(() => { onFiltered?.(rows); }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const options = useMemo(() => {
    const o: Record<string, string[]> = {};
    for (const c of columns) if (c.filter === 'select') o[c.key] = [...new Set(allRows.map((r) => String(c.value(r) ?? '')))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return o;
  }, [allRows, columns]);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const c = columns.find((x) => x.key === sort.key);
    if (!c) return rows;
    return [...rows].sort((a, b) => {
      const va = c.value(a);
      const vb = c.value(b);
      if (va === vb) return 0;
      if (va === null || va === undefined || va === '') return 1;
      if (vb === null || vb === undefined || vb === '') return -1;
      return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true })) * sort.dir;
    });
  }, [rows, sort, columns]);

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const cur = Math.min(page, pages - 1);
  const slice = sorted.slice(cur * pageSize, cur * pageSize + pageSize);
  const exportCols = columns.filter((c) => !c.noExport);
  const exportRows = () => sorted.map((r) => Object.fromEntries(exportCols.map((c) => [c.header, c.value(r) ?? ''])));

  return (
    <div>
      <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 py-2">
        <div className="text-xs font-bold text-slate-500">{tr(`${num(rows.length)} سجل`, `${num(rows.length)} records`)}</div>
        <div className="flex flex-wrap items-center gap-2">
          {toolbar}
          {Object.values(cf).some(Boolean) && <Button size="sm" variant="ghost" onClick={() => setCf({})}>{tr('مسح فلاتر الأعمدة', 'Clear column filters')}</Button>}
          {rows.length > 0 && canExport && (
            <>
              {extraExports?.(sorted)}
              <Button size="sm" variant="outline" onClick={() => exportXlsx([{ name: title ?? 'Data', rows: exportRows() }], exportName)}><Download className="h-3.5 w-3.5" />Excel</Button>
              <Button size="sm" variant="outline" onClick={() => exportCsv(exportRows(), exportName)}><FileText className="h-3.5 w-3.5" />CSV</Button>
              <Button size="sm" variant="outline" onClick={() => printReport({ title: title ?? exportName, columns: exportCols.map((c) => c.header), rows: sorted.map((r) => exportCols.map((c) => c.value(r) ?? null)), dir, filtersNote })}><Printer className="h-3.5 w-3.5" />PDF / {tr('طباعة', 'Print')}</Button>
            </>
          )}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={c.hideOnMobile ? 'hidden md:table-cell' : undefined}>
                  {c.sortable === false ? (
                    c.header
                  ) : (
                    <button className="inline-flex items-center gap-1 font-bold" onClick={() => setSort((s) => (s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 }))}>
                      {c.header}
                      {sort?.key === c.key ? sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" /> : <ChevronsUpDown className="h-3 w-3 opacity-30" />}
                    </button>
                  )}
                </th>
              ))}
            </tr>
            {hasColFilters && (
              <tr className="no-print">
                {columns.map((c) => (
                  <th key={c.key} className={`!top-[33px] !bg-white !py-1 ${c.hideOnMobile ? 'hidden md:table-cell' : ''}`}>
                    {c.filter === 'text' && <input aria-label={`filter ${c.header}`} data-colfilter={c.key} className="field h-7 min-w-16 text-xs font-normal" placeholder="⌕" value={cf[c.key] ?? ''} onChange={(e) => { setCf({ ...cf, [c.key]: e.target.value }); setPage(0); }} />}
                    {c.filter === 'select' && (
                      <select aria-label={`filter ${c.header}`} data-colfilter={c.key} className="field h-7 min-w-16 px-1 text-xs font-normal" value={cf[c.key] ?? ''} onChange={(e) => { setCf({ ...cf, [c.key]: e.target.value }); setPage(0); }}>
                        <option value="">{tr('الكل', 'All')}</option>
                        {options[c.key]?.map((v) => <option key={v} value={v}>{c.filterLabel ? c.filterLabel(v) : v || '—'}</option>)}
                      </select>
                    )}
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {slice.map((r) => (
              <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={`${onRowClick ? 'cursor-pointer' : ''} ${rowClass?.(r) ?? ''}`}>
                {columns.map((c) => (
                  <td key={c.key} className={`${c.className ?? ''} ${c.hideOnMobile ? 'hidden md:table-cell' : ''}`}>
                    {c.render ? c.render(r) : (c.value(r) ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (empty ?? <Empty title={tr('لا توجد بيانات مطابقة', 'No matching records')} />)}
      </div>
      {pages > 1 && (
        <div className="no-print flex items-center justify-between gap-2 px-4 py-2 text-xs">
          <span>{tr(`صفحة ${cur + 1} من ${pages}`, `Page ${cur + 1} of ${pages}`)}</span>
          <div className="flex gap-1">
            <Button size="sm" variant="outline" disabled={cur === 0} onClick={() => setPage(cur - 1)}>{tr('السابق', 'Prev')}</Button>
            <Button size="sm" variant="outline" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>{tr('التالي', 'Next')}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

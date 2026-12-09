import * as XLSX from '@e965/xlsx';
import { toYmd } from './dates';

export type Cell = string | number | boolean | null;
export type Grid = Cell[][];

export interface SheetData {
  name: string;
  /** Excel row number of grid[0] (1-based). Keeps "Source Row" faithful to the spreadsheet. */
  firstRow: number;
  grid: Grid;
}

export interface WorkbookData {
  fileName: string;
  sheets: SheetData[];
}

/**
 * Reads XLSX / XLS / CSV into plain grids. Text cells stay text (so "0880" keeps its zero) and
 * date cells are converted to ISO strings so they never shift with the browser timezone.
 */
export function readWorkbook(data: ArrayBuffer | Uint8Array, fileName: string): WorkbookData {
  const isCsv = /\.(csv|txt)$/i.test(fileName);
  const wb = XLSX.read(data, { type: 'array', cellDates: true, raw: isCsv, dense: false });
  const sheets: SheetData[] = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const ref = ws['!ref'];
    if (!ref) return { name, firstRow: 1, grid: [] };
    const range = XLSX.utils.decode_range(ref);
    const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
    const grid: Grid = raw.map((r) =>
      r.map((v) => {
        if (v instanceof Date) return toYmd(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
        if (v === undefined) return null;
        return v as Cell;
      }),
    );
    return { name, firstRow: range.s.r + 1, grid };
  });
  return { fileName, sheets };
}

/** Writes a table to an XLSX file (browser: triggers download via writeFile). */
export function buildXlsx(sheets: Array<{ name: string; rows: Record<string, unknown>[] }>): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(s.rows);
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31) || 'Sheet1');
  }
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}

export function buildCsv(rows: Record<string, unknown>[]): string {
  const ws = XLSX.utils.json_to_sheet(rows);
  return '﻿' + XLSX.utils.sheet_to_csv(ws);
}

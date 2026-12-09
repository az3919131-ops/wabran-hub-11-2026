import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyDb, type Db } from '../src/data/types';
import { autoMap, buildPlan, detectHeaderRow, type ImportPlan } from '../src/lib/importer';
import { DEFAULT_SETTINGS } from '../src/lib/settings';
import { readWorkbook } from '../src/lib/xlsxIO';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const REF_NOW = new Date('2026-11-29T09:00:00+03:00');
export const SETTINGS = DEFAULT_SETTINGS;

export function loadTuvWorkbook() {
  return readWorkbook(readFileSync(join(ROOT, 'data', 'TUV AUSTRIA.xlsx')), 'TUV AUSTRIA.xlsx');
}

export function importTuv(db: Db = emptyDb(), batchId = 'batch-1'): { plan: ImportPlan; db: Db } {
  const wb = loadTuvWorkbook();
  const sheet = wb.sheets[0];
  const hdr = detectHeaderRow(sheet.grid, 'snapshot');
  const mapping = autoMap(sheet.grid[hdr], 'snapshot');
  const plan = buildPlan({ mode: 'snapshot', sheet, headerRowIndex: hdr, mapping, db, fileName: 'TUV AUSTRIA.xlsx', batchId, now: REF_NOW });
  const out: Db = JSON.parse(JSON.stringify(db));
  for (const w of plan.writes) {
    const list = out[w.table] as unknown as Array<{ id: string }>;
    const i = list.findIndex((r) => r.id === w.row.id);
    if (i >= 0) list[i] = w.row;
    else list.push(w.row);
  }
  return { plan, db: out };
}

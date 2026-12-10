import { buildCsv, buildXlsx } from './xlsxIO';

export const SIGNATURE_LINE = 'Project manager  Eng  Ahmed Zahran';

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function exportXlsx(sheets: Array<{ name: string; rows: Record<string, unknown>[] }>, filename: string) {
  // The signature goes on every exported workbook (last row of each sheet) — see project requirements.
  const withSig = sheets.map((s) => ({ ...s, rows: [...s.rows, {}, { [Object.keys(s.rows[0] ?? { A: '' })[0]]: SIGNATURE_LINE }] }));
  const bytes = buildXlsx(withSig);
  downloadBlob(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportCsv(rows: Record<string, unknown>[], filename: string) {
  downloadBlob(new Blob([buildCsv(rows)], { type: 'text/csv;charset=utf-8' }), filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** "PDF" export = print-ready HTML opened in a new window → the browser's Save as PDF / Print. Arabic shaping is native. */
export function printReport(opts: { title: string; subtitle?: string; columns: string[]; rows: Array<Array<string | number | null>>; dir: 'rtl' | 'ltr'; filtersNote?: string }) {
  const w = window.open('', '_blank');
  if (!w) {
    alert('Please allow pop-ups to print / save as PDF.');
    return;
  }
  const head = opts.columns.map((c) => `<th>${esc(c)}</th>`).join('');
  const body = opts.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c ?? '—')}</td>`).join('')}</tr>`).join('');
  w.document.write(`<!doctype html><html dir="${opts.dir}" lang="${opts.dir === 'rtl' ? 'ar' : 'en'}"><head><meta charset="utf-8"><title>${esc(opts.title)}</title>
<style>
 @page { size: A4 landscape; margin: 12mm; }
 body { font-family: Tahoma, Arial, sans-serif; color:#0F2537; margin:0; font-size:11px; }
 header { background:#0F2537; color:#fff; padding:10px 14px; border-radius:6px; }
 header small { opacity:.8 } h1 { font-size:16px; margin:4px 0 0 }
 .meta { margin:8px 0; color:#475569; font-size:10px }
 table { width:100%; border-collapse:collapse; } th { background:#eef3f8; text-align:start; padding:5px 6px; border:1px solid #d5dde8; font-size:10px }
 td { padding:4px 6px; border:1px solid #e3e9f0; } tr:nth-child(even) td { background:#fafcfe }
 footer { margin-top:14px; border-top:1px solid #d5dde8; padding-top:6px; font-weight:bold; font-size:11px }
 .note { margin-top:6px; font-size:9px; color:#64748b }
</style></head><body>
<header><small>EQUIPMENT CONTROL CENTER — شركة ناصر مانع الوبران وشركاه · السعودية للطاقة — مشاريع منطقة نجران</small><h1>${esc(opts.title)}</h1></header>
<div class="meta">${esc(opts.subtitle ?? '')} ${opts.filtersNote ? ' — ' + esc(opts.filtersNote) : ''} — ${esc(new Date().toLocaleString(opts.dir === 'rtl' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { timeZone: 'Asia/Riyadh' }))} (Asia/Riyadh)</div>
<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
<div class="note">${opts.dir === 'rtl' ? 'تواريخ TUV مأخوذة من السجل ولم يتم التحقق منها مستقلاً من الجهة المصدرة ما لم يُذكر خلاف ذلك.' : 'TUV dates are taken from the register and have not been independently verified with the issuing body unless stated otherwise.'}</div>
<footer style="white-space:pre">${SIGNATURE_LINE}</footer>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`);
  w.document.close();
}

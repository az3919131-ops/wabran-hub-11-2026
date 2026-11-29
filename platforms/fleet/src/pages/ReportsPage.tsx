import { Download, FileText, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FilterBar } from '../components/shared/FilterBar';
import { Button, Card, CardHeader, Checkbox, Notice, PageTitle } from '../components/ui/ui';
import { useLang } from '../i18n';
import { exportCsv, exportXlsx, printReport } from '../lib/export';
import { activeFilterCount } from '../lib/filters';
import { REPORTS } from '../lib/reports';
import { useApp } from '../store/AppProvider';
import { useFilters } from '../store/FilterContext';

export default function ReportsPage() {
  const { tr, lang, dir } = useLang();
  const { db, settings, now, views } = useApp();
  const { filtered, filter } = useFilters();
  const [id, setId] = useState(REPORTS[0].id);
  const [apply, setApply] = useState(true);
  const def = REPORTS.find((r) => r.id === id)!;
  const n = activeFilterCount(filter);
  const result = useMemo(() => def.run({ views: apply ? filtered : views, db, settings, now, lang }), [def, apply, filtered, views, db, settings, now, lang]);
  const title = lang === 'ar' ? def.ar : def.en;
  const asObjects = () => result.rows.map((r) => Object.fromEntries(result.columns.map((c, i) => [c, r[i] ?? ''])));
  const note = apply && n ? tr(`مع ${n} فلاتر نشطة`, `${n} active filters applied`) : undefined;

  return (
    <div>
      <PageTitle title={tr('مركز التقارير', 'Report Center')} subtitle={tr('18 تقريراً — تحترم الفلاتر المختارة — تصدير Excel / PDF / CSV / طباعة', '18 reports — respect the selected filters — export Excel / PDF / CSV / print')} />
      <FilterBar compact />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <Card className="no-print h-fit">
          <CardHeader title={tr('التقارير', 'Reports')} />
          <ul className="max-h-[70vh] overflow-y-auto p-1">
            {REPORTS.map((r, i) => (
              <li key={r.id}>
                <button onClick={() => setId(r.id)} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-[13px] font-bold ${r.id === id ? 'bg-teal text-white' : 'hover:bg-slate-50'}`}>
                  <span className="num w-5 shrink-0 text-[11px] opacity-60">{i + 1}</span>{lang === 'ar' ? r.ar : r.en}
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="min-w-0">
          <CardHeader title={title} subtitle={`${result.rows.length} ${tr('صف', 'rows')}${note ? ` — ${note}` : ''}`} actions={
            <>
              <Checkbox checked={apply} onChange={setApply} label={tr('تطبيق الفلاتر الحالية', 'Apply current filters')} />
              <Button size="sm" variant="outline" onClick={() => exportXlsx([{ name: title.slice(0, 28), rows: asObjects() }], `${def.id}`)}><Download className="h-3.5 w-3.5" />Excel</Button>
              <Button size="sm" variant="outline" onClick={() => exportCsv(asObjects(), def.id)}><FileText className="h-3.5 w-3.5" />CSV</Button>
              <Button size="sm" variant="outline" onClick={() => printReport({ title, columns: result.columns, rows: result.rows, dir, filtersNote: note })}><Printer className="h-3.5 w-3.5" />PDF</Button>
              <Button size="sm" variant="outline" onClick={() => window.print()}>{tr('طباعة', 'Print')}</Button>
            </>} />
          <div className="print-only px-4 pt-2 text-sm font-bold">{title}</div>
          <div className="overflow-x-auto">
            <table className="tbl"><thead><tr>{result.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>{result.rows.slice(0, 500).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c === null || c === '' ? '—' : String(c)}</td>)}</tr>)}</tbody></table>
            {result.rows.length === 0 && <div className="p-8 text-center text-sm text-slate-500">{tr('لا توجد بيانات لهذا التقرير', 'No data for this report')}</div>}
            {result.rows.length > 500 && <div className="p-3 text-xs text-slate-500">{tr('المعاينة أول 500 صف؛ التصدير يشمل الكل.', 'Preview shows the first 500 rows; exports include all.')}</div>}
          </div>
          <Notice className="m-4">{tr('تواريخ TUV مأخوذة من السجل ولم يتم التحقق منها مستقلاً من الجهة المصدرة ما لم يُذكر خلاف ذلك.', 'TUV dates come from the register and are not independently verified with the issuer unless stated.')}</Notice>
        </Card>
      </div>
    </div>
  );
}

import { CheckCircle2, FileSpreadsheet, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { DataTable, type Col } from '../components/shared/DataTable';
import { Badge, Button, Card, CardHeader, Field, Notice, PageTitle, Select, Spinner, Tabs, useToast } from '../components/ui/ui';
import type { TableName } from '../data/types';
import { useLang } from '../i18n';
import { evaluateTransition } from '../lib/readiness';
import { uid } from '../lib/id';
import { IMPORT_MODES, MODE_FIELDS, autoMap, buildPlan, detectHeaderRow, type ImportMode, type ImportPlan, type Mapping, type PlanRow } from '../lib/importer';
import { readWorkbook, type WorkbookData } from '../lib/xlsxIO';
import { useApp } from '../store/AppProvider';

const MODE_LABEL: Record<ImportMode, { ar: string; en: string; hint: { ar: string; en: string } }> = {
  snapshot: { ar: 'استيراد لقطة معدات (مثل TUV AUSTRIA)', en: 'Import new equipment snapshot (e.g. TUV AUSTRIA)', hint: { ar: 'يضيف المعدات غير الموجودة ويحدّث الموجودة بحسب NP# ويسجل شهادة TUV مع نصها الأصلي.', en: 'Adds missing equipment, updates existing ones by NP#, and records the TUV certificate with its original text.' } },
  add_new: { ar: 'إضافة معدات جديدة', en: 'Add new equipment', hint: { ar: 'يتخطى المعدات الموجودة مسبقاً.', en: 'Skips equipment that already exists.' } },
  update_existing: { ar: 'تحديث معدات موجودة', en: 'Update existing equipment', hint: { ar: 'يحدّث الحقول المعبأة فقط ولا يمسح قيماً.', en: 'Only filled fields are updated; nothing is blanked.' } },
  inspections: { ar: 'استيراد سجلات الفحص / الشهادات', en: 'Import inspection records', hint: { ar: 'سجل شهادة جديد لكل صف، وتبقى القديمة محفوظة.', en: 'A new certificate record per row; old ones are kept.' } },
  maintenance: { ar: 'استيراد سجلات الصيانة', en: 'Import maintenance records', hint: { ar: 'يتخطى السجلات المكررة.', en: 'Duplicates are skipped.' } },
  daily_status: { ar: 'استيراد الحالة اليومية', en: 'Import daily status', hint: { ar: 'لا تتجاوز الحالة موانع السلامة؛ الحالات الحساسة تذهب للاعتماد.', en: 'Never bypasses safety holds; sensitive statuses go to approval.' } },
};

export default function ImportPage() {
  const { tr, lang, dateTime } = useLang();
  const { db, save, audit, user, views } = useApp();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<'wizard' | 'history'>('wizard');
  const [wb, setWb] = useState<WorkbookData | null>(null);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [mode, setMode] = useState<ImportMode>('snapshot');
  const [headerIdx, setHeaderIdx] = useState(0);
  const [mapping, setMapping] = useState<Mapping>({});
  const [project, setProject] = useState<string>(db.projects[0]?.id ?? '');
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [includeConflicts, setIncludeConflicts] = useState(false);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ ok: number; failed: string[]; batch: string } | null>(null);
  const batchId = useRef(uid());

  const sheet = wb?.sheets[sheetIdx];
  const fields = MODE_FIELDS[mode];

  const loadFile = async (file: File) => {
    setErr(null); setPlan(null); setResult(null);
    if (/\.(pdf|jpe?g|png)$/i.test(file.name)) return setErr(tr('PDF والصور تُرفق كمستندات على ملف المعدة فقط؛ لا توجد طريقة استخراج معتمدة لقراءة بيانات منها.', 'PDF and images can only be attached as documents on an equipment profile; there is no approved extraction method to read data from them.'));
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return setErr(tr('نوع ملف غير مدعوم (xlsx / xls / csv)', 'Unsupported file type (xlsx / xls / csv)'));
    if (file.size > 15 * 1024 * 1024) return setErr(tr('الملف أكبر من 15 MB', 'File larger than 15 MB'));
    try {
      const w = readWorkbook(await file.arrayBuffer(), file.name);
      if (!w.sheets.length) return setErr(tr('لا توجد أوراق في الملف', 'No worksheets found'));
      setWb(w); setSheetIdx(0);
      const h = detectHeaderRow(w.sheets[0].grid, mode);
      setHeaderIdx(h); setMapping(autoMap(w.sheets[0].grid[h] ?? [], mode));
      batchId.current = uid();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };

  const reDetect = (si: number, m: ImportMode) => {
    const s = wb!.sheets[si];
    const h = detectHeaderRow(s.grid, m);
    setHeaderIdx(h); setMapping(autoMap(s.grid[h] ?? [], m)); setPlan(null);
  };

  const missingRequired = fields.filter((f) => f.required && (mapping[f.key] === null || mapping[f.key] === undefined));

  const validate = () => {
    if (!wb || !sheet) return;
    setPlan(buildPlan({
      mode, sheet, headerRowIndex: headerIdx, mapping, db, fileName: wb.fileName, batchId: batchId.current, now: new Date(), userLabel: user?.email, defaultProjectId: project || null,
      evalTransition: (equipmentId, to) => {
        const v = views.find((x) => x.e.id === equipmentId);
        if (!v) return { allowed: true, requiresApproval: false, reasons: [] };
        const g = evaluateTransition(v, to, user?.role ?? 'viewer');
        return { allowed: g.allowed, requiresApproval: g.requiresApproval, reasons: g.reasons };
      },
    }));
  };

  const run = async () => {
    if (!plan || !wb) return;
    setBusy(true); setResult(null);
    const failed: string[] = [];
    let ok = 0;
    const writes = includeConflicts ? [...plan.writes, ...plan.heldWrites] : plan.writes;
    const msg = tr(`تأكيد الحفظ: إضافة ${plan.counts.add}، تحديث ${plan.counts.update}${includeConflicts ? `، وتطبيق ${plan.counts.conflict} تعارض` : `، وتعارضات محجوزة ${plan.counts.conflict}`}. لن تُحذف أي معدة غائبة عن الملف.`, `Confirm: add ${plan.counts.add}, update ${plan.counts.update}${includeConflicts ? `, apply ${plan.counts.conflict} conflicts` : `, ${plan.counts.conflict} conflicts held`}. Equipment missing from the file is never deleted.`);
    if (!window.confirm(msg)) { setBusy(false); return; }
    setProgress({ done: 0, total: writes.length });
    try {
      await save('import_batches', { id: batchId.current, file_name: wb.fileName, mode, sheet_name: sheet?.name ?? null, started_at: new Date().toISOString(), user_label: user?.email ?? null, total_rows: plan.counts.total, added: 0, updated: 0, skipped: 0, errors: [] });
      for (let i = 0; i < writes.length; i++) {
        const w = writes[i];
        try { await save(w.table as TableName, w.row as never, { source: 'excel', audit: `import:${mode}` }); ok++; } catch (e) { failed.push(`${w.table}/${String((w.row as { np_number?: string }).np_number ?? w.row.id).slice(0, 12)}: ${e instanceof Error ? e.message : e}`); }
        setProgress({ done: i + 1, total: writes.length });
      }
      await save('import_batches', { id: batchId.current, finished_at: new Date().toISOString(), added: plan.counts.add, updated: plan.counts.update, skipped: plan.counts.skip + plan.counts.unchanged, errors: [...plan.rows.filter((r) => r.action === 'error').map((r) => `row ${r.rowNo}: ${r.issues.map((x) => x.message).join('; ')}`), ...failed], summary: { title: plan.title, duplicate_sl: plan.duplicateSl, counts: plan.counts } });
      await audit('import', 'import_batches', batchId.current, { file: wb.fileName, mode, counts: plan.counts, failed: failed.length });
      setResult({ ok, failed, batch: batchId.current });
      toast(failed.length ? tr('اكتمل الاستيراد مع أخطاء', 'Import finished with errors') : tr('اكتمل الاستيراد', 'Import completed'), failed.length ? 'error' : 'success');
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); setProgress(null); }
  };

  const rows = useMemo(() => (plan ? (onlyIssues ? plan.rows.filter((r) => r.issues.length || r.action === 'error') : plan.rows) : []), [plan, onlyIssues]);
  const actionTone = { add: 'green', update: 'blue', conflict: 'orange', unchanged: 'gray', skip: 'orange', error: 'red' } as const;
  const actionText = { add: tr('إضافة', 'Add'), update: tr('تحديث', 'Update'), conflict: tr('تعارض', 'Conflict'), unchanged: tr('دون تغيير', 'Unchanged'), skip: tr('تخطي', 'Skip'), error: tr('خطأ', 'Error') };
  const cols: Col<PlanRow>[] = [
    { key: 'r', header: tr('صف', 'Row'), value: (r) => r.rowNo, render: (r) => <span className="num">{r.rowNo}</span> },
    { key: 'np', header: 'NP#', value: (r) => r.np, render: (r) => <span className="num font-bold">{r.np || '—'}</span> },
    { key: 'l', header: tr('الوصف', 'Description'), value: (r) => r.label },
    { key: 'a', header: tr('الإجراء', 'Action'), value: (r) => r.action, render: (r) => <Badge tone={actionTone[r.action]}>{actionText[r.action]}</Badge> },
    { key: 'c', header: tr('التغييرات', 'Changes'), value: (r) => r.changes.map((c) => `${c.field}: ${String(c.from ?? '∅')} → ${String(c.to ?? '∅')}`).join(' | '), render: (r) => <div className="max-w-xs text-[11px]">{r.changes.map((c, i) => <div key={i}><b>{c.field}</b>: {String(c.from ?? '∅')} → {String(c.to ?? '∅')}</div>)}</div> },
    { key: 'i', header: tr('ملاحظات التحقق', 'Validation'), value: (r) => r.issues.map((i) => i.message).join(' | '), render: (r) => <div className="max-w-sm space-y-0.5 text-[11px]">{r.issues.map((i, k) => <div key={k} className={i.level === 'error' ? 'font-bold text-danger' : i.level === 'warning' ? 'text-orange-700' : 'text-slate-500'}>{i.level === 'error' ? '✖' : i.level === 'warning' ? '⚠' : 'ℹ'} {i.message}</div>)}</div> },
  ];

  return (
    <div>
      <PageTitle title="DATA IMPORT CENTER" subtitle={tr('استيراد ديناميكي: رفع ← ورقة ← رؤوس ← معاينة ← تحقق ← مطابقة NP ← تكرارات ← مراجعة ← استيراد ← نتائج. لا يُحذف شيء تلقائياً.', 'Upload → sheet → headers → preview → validate → match by NP → duplicates → review → import → results. Nothing is deleted automatically.')} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'wizard', label: tr('معالج الاستيراد', 'Import wizard') }, { id: 'history', label: tr('سجل الاستيراد', 'Import history'), count: db.import_batches.length }]} />
      <div className="mt-3 space-y-4">
        {tab === 'wizard' && (
          <>
            {err && <Notice tone="red">{err}</Notice>}
            <Card>
              <CardHeader title={tr('1) الملف والوضع', '1) File and mode')} />
              <div className="grid grid-cols-1 gap-3 p-4 lg:grid-cols-2">
                <div
                  className="flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-4 text-center hover:border-teal"
                  onClick={() => fileRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void loadFile(f); }}
                >
                  <FileSpreadsheet className="h-8 w-8 text-teal" />
                  <div className="text-sm font-bold">{wb ? wb.fileName : tr('اسحب الملف هنا أو اضغط للاختيار', 'Drop a file here or click to choose')}</div>
                  <div className="text-[11px] text-slate-500">XLSX · XLS · CSV</div>
                  <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.pdf,.jpg,.jpeg,.png" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void loadFile(f); e.target.value = ''; }} />
                </div>
                <div className="space-y-3">
                  <Field label={tr('وضع الاستيراد', 'Import mode')} hint={MODE_LABEL[mode].hint[lang]}>
                    <Select value={mode} onChange={(e) => { const m = e.target.value as ImportMode; setMode(m); if (wb) reDetect(sheetIdx, m); }}>
                      {IMPORT_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m][lang]}</option>)}
                    </Select>
                  </Field>
                  {(mode === 'snapshot' || mode === 'add_new') && (
                    <Field label={tr('المشروع للمعدات الجديدة', 'Project for new equipment')} hint={tr('تُسند المعدات الجديدة لهذا المشروع (يمكن تغييره لاحقاً).', 'New equipment is assigned to this project (changeable later).')}>
                      <Select value={project} onChange={(e) => setProject(e.target.value)}><option value="">—</option>{db.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
                    </Field>
                  )}
                  <Notice>{tr('PDF والصور: تُرفق على ملف المعدة (360°) ولا تُقرأ كبيانات.', 'PDF and images: attach on the equipment profile (360°); they are not parsed as data.')}</Notice>
                </div>
              </div>
            </Card>

            {wb && sheet && (
              <Card>
                <CardHeader title={tr('2) الورقة والرؤوس والربط', '2) Worksheet, headers and mapping')} subtitle={sheet.grid[0] && detectTitleText(sheet.grid, headerIdx)} />
                <div className="space-y-3 p-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label={tr('الورقة', 'Worksheet')}><Select value={sheetIdx} onChange={(e) => { const i = Number(e.target.value); setSheetIdx(i); reDetect(i, mode); }}>{wb.sheets.map((s, i) => <option key={s.name} value={i}>{s.name} ({s.grid.length})</option>)}</Select></Field>
                    <Field label={tr('صف الرؤوس (رقم Excel)', 'Header row (Excel row no.)')}><Select value={headerIdx} onChange={(e) => { const h = Number(e.target.value); setHeaderIdx(h); setMapping(autoMap(sheet.grid[h] ?? [], mode)); setPlan(null); }}>{sheet.grid.slice(0, 25).map((_, i) => <option key={i} value={i}>{sheet.firstRow + i}: {sheet.grid[i].filter((c) => c !== null).slice(0, 4).join(' | ').slice(0, 60)}</option>)}</Select></Field>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {fields.map((f) => (
                      <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
                        <Select value={mapping[f.key] ?? ''} onChange={(e) => { setMapping({ ...mapping, [f.key]: e.target.value === '' ? null : Number(e.target.value) }); setPlan(null); }}>
                          <option value="">{tr('— غير مربوط', '— not mapped')}</option>
                          {(sheet.grid[headerIdx] ?? []).map((h, i) => <option key={i} value={i}>{String(h ?? `col ${i + 1}`)}</option>)}
                        </Select>
                      </Field>
                    ))}
                  </div>
                  {missingRequired.length > 0 && <Notice tone="yellow">{tr('أعمدة مطلوبة غير مربوطة', 'Required columns not mapped')}: {missingRequired.map((f) => f.label).join(', ')}</Notice>}
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="tbl text-xs"><thead><tr>{(sheet.grid[headerIdx] ?? []).map((h, i) => <th key={i}>{String(h ?? '')}</th>)}</tr></thead>
                      <tbody>{sheet.grid.slice(headerIdx + 1, headerIdx + 6).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="ltr">{c === null ? '' : typeof c === 'string' ? JSON.stringify(c).slice(1, -1) : String(c)}</td>)}</tr>)}</tbody></table>
                  </div>
                  <div className="text-[11px] text-slate-500">{tr('المعاينة: أول 5 صفوف. النصوص تُعرض كما هي (مثل الأصفار البادئة).', 'Preview: first 5 rows. Text is shown as-is (e.g. leading zeros).')}</div>
                  <Button variant="primary" disabled={missingRequired.length > 0} onClick={validate}>{tr('3) تحقق وراجع التغييرات', '3) Validate and review changes')}</Button>
                </div>
              </Card>
            )}

            {plan && (
              <Card>
                <CardHeader title={tr('4) مراجعة التغييرات قبل الاستيراد', '4) Review changes before import')} subtitle={plan.title ? `${tr('عنوان الورقة', 'Sheet title')}: ${plan.title}` : undefined} actions={<label className="flex items-center gap-1 text-xs"><input type="checkbox" className="accent-teal" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} />{tr('الصفوف ذات الملاحظات فقط', 'Rows with issues only')}</label>} />
                <div className="flex flex-wrap gap-2 px-4 py-3 text-xs">
                  <Badge tone="gray">{tr('إجمالي', 'Total')}: {plan.counts.total}</Badge><Badge tone="green">{tr('إضافة', 'Add')}: {plan.counts.add}</Badge><Badge tone="blue">{tr('تحديث', 'Update')}: {plan.counts.update}</Badge><Badge tone="orange">{tr('تعارض', 'Conflict')}: {plan.counts.conflict}</Badge><Badge tone="gray">{tr('دون تغيير', 'Unchanged')}: {plan.counts.unchanged}</Badge><Badge tone="orange">{tr('تخطي', 'Skip')}: {plan.counts.skip}</Badge><Badge tone="red">{tr('أخطاء', 'Errors')}: {plan.counts.error}</Badge>
                  {plan.duplicateSl.length > 0 && <Badge tone="orange">{tr('SL# مكرر', 'Duplicate SL#')}: {plan.duplicateSl.join(', ')}</Badge>}
                  {plan.duplicateNps.length > 0 && <Badge tone="red">{tr('NP# مكرر', 'Duplicate NP#')}: {plan.duplicateNps.join(', ')}</Badge>}
                </div>
                <DataTable columns={cols} rows={rows} rowKey={(r) => String(r.rowNo)} exportName="import-review" title={tr('مراجعة الاستيراد', 'Import review')} pageSize={50} rowClass={(r) => (r.action === 'error' ? 'bg-danger/5' : r.action === 'conflict' ? 'bg-warning/10' : undefined)} />
                <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 p-4">
                  {plan.counts.conflict > 0 && <label className="flex w-full items-center gap-2 text-xs font-bold text-orange-800"><input type="checkbox" className="accent-teal" checked={includeConflicts} onChange={(e) => setIncludeConflicts(e.target.checked)} />{tr(`تطبيق صفوف التعارض أيضاً (${plan.counts.conflict}) — تكتب قيم الملف فوق تعديلات أحدث أو قرار مراجع`, `Also apply the conflicting rows (${plan.counts.conflict}) — the file overwrites newer edits or a reviewer decision`)}</label>}
                  <Button variant="brand" size="lg" loading={busy} disabled={plan.writes.length === 0 && !(includeConflicts && plan.heldWrites.length)} onClick={run}><Upload className="h-4 w-4" />{tr(`5) تأكيد وحفظ (${plan.writes.length + (includeConflicts ? plan.heldWrites.length : 0)} عملية كتابة)`, `5) Confirm & save (${plan.writes.length + (includeConflicts ? plan.heldWrites.length : 0)} writes)`)}</Button>
                  {progress && <span className="inline-flex items-center gap-2 text-sm"><Spinner /> {progress.done}/{progress.total}</span>}
                  {plan.writes.length === 0 && <span className="text-xs text-slate-500">{tr('لا توجد تغييرات للكتابة.', 'Nothing to write.')}</span>}
                </div>
              </Card>
            )}

            {result && (
              <Notice tone={result.failed.length ? 'yellow' : 'green'} title={tr('6) نتيجة الاستيراد', '6) Import result')}>
                <div className="mt-1 flex items-center gap-2 text-sm font-bold"><CheckCircle2 className="h-4 w-4" />{tr(`نُفذت ${result.ok} عملية بنجاح`, `${result.ok} writes succeeded`)}{result.failed.length > 0 && ` — ${result.failed.length} ${tr('فشلت', 'failed')}`}</div>
                {result.failed.map((f, i) => <div key={i} className="text-danger">• {f}</div>)}
                <div className="mt-1">{tr('رقم الدفعة', 'Batch id')}: <span className="ltr">{result.batch}</span> — {tr('لم يُحذف أي سجل قديم.', 'No existing record was deleted.')}</div>
              </Notice>
            )}
          </>
        )}

        {tab === 'history' && (
          <Card>
            <DataTable
              rowKey={(b) => b.id}
              exportName="import-history"
              title={tr('سجل الاستيراد', 'Import history')}
              rows={[...db.import_batches].sort((a, b) => b.started_at.localeCompare(a.started_at))}
              columns={[
                { key: 'f', header: tr('الملف', 'File'), value: (b) => b.file_name },
                { key: 'm', header: tr('الوضع', 'Mode'), value: (b) => b.mode },
                { key: 's', header: tr('بدأ', 'Started'), value: (b) => b.started_at, render: (b) => dateTime(b.started_at) },
                { key: 'u', header: tr('المستخدم', 'User'), value: (b) => b.user_label },
                { key: 't', header: tr('الصفوف', 'Rows'), value: (b) => b.total_rows },
                { key: 'a', header: tr('أُضيف', 'Added'), value: (b) => b.added },
                { key: 'up', header: tr('حُدِّث', 'Updated'), value: (b) => b.updated },
                { key: 'sk', header: tr('تخطي', 'Skipped'), value: (b) => b.skipped },
                { key: 'e', header: tr('أخطاء', 'Errors'), value: (b) => b.errors.length, render: (b) => (b.errors.length ? <Badge tone="red" title={b.errors.join('\n')}>{b.errors.length}</Badge> : '0') },
              ] as Col<(typeof db.import_batches)[number]>[]}
            />
          </Card>
        )}
      </div>
    </div>
  );
}

function detectTitleText(grid: import('../lib/xlsxIO').Cell[][], headerIdx: number): string | undefined {
  for (let i = 0; i < headerIdx; i++) {
    const c = grid[i].find((x) => x !== null && String(x).trim());
    if (c) return String(c);
  }
  return undefined;
}

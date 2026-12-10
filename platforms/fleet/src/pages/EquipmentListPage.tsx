import { MapPin, MonitorPlay, Plus, Presentation, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DataTable, type Col } from '../components/shared/DataTable';
import { DocBox, stateTone } from '../components/shared/DocBox';
import { FilterBar } from '../components/shared/FilterBar';
import { AvailabilityBadge, Countdown, InspBadge, MaintBadge, ReadinessBadge, VerificationBadge } from '../components/shared/badges';
import { Badge, Button, Card, Notice, PageTitle, cn } from '../components/ui/ui';
import { useLang } from '../i18n';
import { AVAILABILITY, INSP_STATUS, LOC_SOURCE, MAINT_STATUS, OP_STATUS, TUV_STATUS, VERIFICATION } from '../i18n/labels';
import { todayInRiyadh } from '../lib/dates';
import { DOC_KINDS, DOC_KIND_LABEL, EXPIRY_STATE_LABEL, buildSlot, expiryText, groupDocs, matchesQuick, summarizeSlots, type DocKind, type DocQuick, type DocSlot } from '../lib/docs';
import { activeFilterCount } from '../lib/filters';
import type { EquipmentView } from '../lib/readiness';
import { requiredActionKey } from '../lib/tuv';
import { openPresentation, exportPptx } from '../lib/presentation';
import { useApp } from '../store/AppProvider';
import { useFilters } from '../store/FilterContext';

export type Preset = 'all' | 'ready' | 'stopped' | 'needs-inspection' | 'expired';

export const ACTION_TEXT: Record<string, { ar: string; en: string }> = {
  'action.renew_expired': { ar: 'تجديد الفحص — لا تشغيل حتى المراجعة', en: 'Renew inspection — no operation until reviewed' },
  'action.obtain_certificate': { ar: 'الحصول على شهادة TUV وتسجيلها', en: 'Obtain and record a TUV certificate' },
  'action.reverify': { ar: 'إعادة التحقق من الشهادة', en: 'Re-verify the certificate' },
  'action.schedule_inspection': { ar: 'جدولة الفحص قبل الانتهاء', en: 'Schedule inspection before expiry' },
  'action.verify_certificate': { ar: 'مطابقة التاريخ مع الشهادة الأصلية', en: 'Check the date against the original certificate' },
  'action.none': { ar: '—', en: '—' },
};

export interface Row {
  v: EquipmentView;
  slots: Record<DocKind, DocSlot>;
}

const PRESETS: Record<Preset, (v: EquipmentView) => boolean> = {
  all: () => true,
  // «الجاهزة» = لا موانع الآن (تُستبعد فوراً عند فتح ملاحظة سلامة حرجة)
  ready: (v) => v.availability === 'ready',
  stopped: (v) => v.availability === 'out_of_service' || v.availability === 'blocked',
  'needs-inspection': (v) => v.needsInspection,
  expired: (v) => v.tuv.status === 'expired',
};

/** Last known location: text + time + source; "قديم" after the admin-set period; "غير متوفر" when none. */
export function LastLocation({ v, className }: { v: EquipmentView; className?: string }) {
  const { tr, lbl, dateTime } = useLang();
  const l = v.location.loc;
  if (!l) return <span className={cn('text-xs text-slate-400', className)}><MapPin className="me-1 inline h-3 w-3" />{tr('الموقع غير متوفر', 'Location not available')}</span>;
  return (
    <span className={cn('text-xs', className)}>
      <MapPin className="me-1 inline h-3 w-3 text-teal" />
      {l.place_text || v.site?.name || <span className="ltr">{l.latitude.toFixed(4)}, {l.longitude.toFixed(4)}</span>}
      <span className="text-slate-500"> · {dateTime(l.reported_at)} · {lbl(LOC_SOURCE, l.source)}</span>
      {v.location.freshness === 'stale' && <Badge tone="orange" className="ms-1">{tr('قديم', 'Stale')}</Badge>}
    </span>
  );
}

/** The five separate statuses — never merged into one. */
export function FiveStatuses({ v }: { v: EquipmentView }) {
  const { tr } = useLang();
  const cell = (label: string, node: React.ReactNode) => (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md bg-slate-50 px-1.5 py-1">
      <span className="truncate text-[10px] font-bold text-slate-500">{label}</span>
      <span className="min-w-0">{node}</span>
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-1 sm:grid-cols-3" data-five-statuses>
      {cell(tr('انتهاء TUV', 'TUV expiry'), <Countdown info={v.tuv} />)}
      {cell(tr('التحقق من الشهادة', 'Certificate verification'), <VerificationBadge v={v.tuv.verification === 'none' ? 'not_independently_verified' : v.tuv.verification} />)}
      {cell(tr('الفحص', 'Inspection'), <InspBadge s={v.inspection.status} />)}
      {cell(tr('الصيانة', 'Maintenance'), <MaintBadge s={v.maintenance.status} />)}
      {cell(tr('الجاهزية التشغيلية', 'Operational readiness'), <span className="flex flex-wrap gap-0.5"><AvailabilityBadge a={v.availability} />{v.readiness.level === 'blocked' && <ReadinessBadge v={v} />}</span>)}
    </div>
  );
}

function SummaryPanel({ rows, quick, setQuick }: { rows: Row[]; quick: DocQuick | null; setQuick: (q: DocQuick | null) => void }) {
  const { tr, lang, num } = useLang();
  const sum = useMemo(() => summarizeSlots(rows.map((r) => r.slots)), [rows]);
  const chip = (q: DocQuick, label: string, n: number, tone: 'red' | 'orange' | 'gray' | 'darkred') => (
    <button
      type="button"
      key={q}
      data-quick={q}
      onClick={() => setQuick(quick === q ? null : q)}
      className={cn('flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-start text-xs font-bold transition', quick === q ? 'border-navy bg-navy text-white' : 'border-slate-200 bg-white hover:border-teal')}
    >
      <span>{label}</span>
      <Badge tone={quick === q ? 'navy' : n ? tone : 'gray'}>{num(n)}</Badge>
    </button>
  );
  return (
    <Card className="no-print mb-3 p-3" data-summary>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-extrabold">{tr('ملخص الوثائق', 'Documents summary')} <span className="text-xs font-normal text-slate-500">({num(rows.length)} {tr('معدة', 'equipment')})</span></div>
        {quick && <Button size="sm" variant="ghost" onClick={() => setQuick(null)}><X className="h-3.5 w-3.5" />{tr('إلغاء فلتر الملخص', 'Clear summary filter')}</Button>}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {DOC_KINDS.map((k) => {
          const s = sum[k];
          const total = Math.max(1, rows.length);
          const seg = [
            { n: s.expired, c: 'bg-red-800', l: EXPIRY_STATE_LABEL.expired[lang] },
            { n: s.today + s.d7, c: 'bg-danger', l: tr('حتى 7 أيام', '≤ 7 days') },
            { n: s.d30, c: 'bg-warning', l: EXPIRY_STATE_LABEL.d30[lang] },
            { n: s.valid, c: 'bg-success', l: EXPIRY_STATE_LABEL.valid[lang] },
            { n: s.noDate, c: 'bg-slate-300', l: EXPIRY_STATE_LABEL.no_date[lang] },
          ];
          return (
            <div key={k} className="rounded-lg border border-slate-200 p-2">
              <div className="mb-1 text-xs font-extrabold">{DOC_KIND_LABEL[k][lang]}</div>
              <div className="mb-2 flex h-2.5 overflow-hidden rounded-full bg-slate-100" title={seg.map((x) => `${x.l}: ${x.n}`).join(' · ')}>
                {seg.map((x, i) => x.n > 0 && <div key={i} className={x.c} style={{ width: `${(x.n / total) * 100}%` }} />)}
              </div>
              <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
                {chip(`${k}:expired` as DocQuick, EXPIRY_STATE_LABEL.expired[lang], s.expired, 'darkred')}
                {chip(`${k}:soon` as DocQuick, tr('قريبة الانتهاء (≤30)', 'Expiring ≤30 d'), s.today + s.d7 + s.d30, 'orange')}
                {chip(`${k}:no_date` as DocQuick, EXPIRY_STATE_LABEL.no_date[lang], s.noDate, 'gray')}
                {chip(`${k}:missing` as DocQuick, tr('مرفق ناقص', 'File missing'), s.missingFile, 'red')}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function EquipmentCard({ r }: { r: Row }) {
  const { tr } = useLang();
  const { v } = r;
  return (
    <Card className={cn('overflow-hidden', v.readiness.level === 'blocked' && 'border-danger/40')} data-eqcard={v.e.np_number}>
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-3 py-2">
        <div className="min-w-0">
          <Link to={`/equipment/${v.e.id}`} className="num text-lg font-extrabold text-brand">NP# {v.e.np_number}</Link>
          <div className="truncate text-sm font-bold">{v.e.description}</div>
          <LastLocation v={v} className="block truncate" />
        </div>
        {v.openSafety.some((s) => s.severity === 'critical') && <Badge tone="red">Safety Hold</Badge>}
      </div>
      <div className="space-y-2 p-2">
        <FiveStatuses v={v} />
        <div className="grid grid-cols-2 gap-2">
          {DOC_KINDS.map((k) => <DocBox key={k} equipmentId={v.e.id} np={v.e.np_number} slot={r.slots[k]} compact />)}
        </div>
        <Link to={`/equipment/${v.e.id}`} className="block rounded-lg bg-slate-50 py-1.5 text-center text-xs font-bold text-brand">{tr('ملف المعدة 360°', 'Equipment 360° profile')}</Link>
      </div>
    </Card>
  );
}

export default function EquipmentListPage({ preset }: { preset: Preset }) {
  const { tr, lang, lbl, date, ago } = useLang();
  const { can, db, now, fileUrl } = useApp();
  const { filtered, filter } = useFilters();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [quick, setQuick] = useState<DocQuick | null>(null);
  const [visible, setVisible] = useState<Row[] | null>(null);

  const today = todayInRiyadh(now);
  const base: Row[] = useMemo(() => {
    const g = groupDocs(db);
    return filtered.filter(PRESETS[preset]).map((v) => {
      const d = g.get(v.e.id) ?? [];
      return { v, slots: { registration: buildSlot('registration', d, today, v), tuv_certificate: buildSlot('tuv_certificate', d, today, v) } };
    });
  }, [filtered, preset, db, today]);

  const searched = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return base;
    return base.filter((r) => r.v.e.np_number.toLowerCase().includes(s) || r.v.e.description.toLowerCase().includes(s) || (r.v.e.plate_number ?? '').toLowerCase().includes(s));
  }, [base, q]);
  const rows = useMemo(() => searched.filter((r) => matchesQuick(r.slots, quick)), [searched, quick]);

  const titles: Record<Preset, [string, string, string]> = {
    all: ['جميع المعدات', 'All Equipment', 'كل معدة ببطاقة: NP#، الوصف، آخر موقع معروف، الحالات الخمس المنفصلة، و«استمارة المعدة» و«شهادة TUV».'],
    ready: ['المعدات الجاهزة للعمل', 'Ready Equipment', 'حالتها «متاحة/احتياط» ولا توجد موانع (سلامة، صيانة، TUV منتهٍ أو ناقص). المعدة لا تظهر هنا لمجرد أن تاريخ TUV لم ينتهِ.'],
    stopped: ['المعدات المتوقفة / غير الجاهزة', 'Stopped / Not-ready Equipment', 'خارج الخدمة أو محجوبة بسبب مانع (Safety Hold، شهادة منتهية أو ناقصة، فحص غير ناجح).'],
    'needs-inspection': ['المعدات التي تحتاج فحصاً', 'Equipment Needing Inspection', 'فحص دوري متأخر/قريب، شهادة TUV منتهية أو تنتهي خلال 30 يوماً أو بلا سجل، أو حالتها «تحت الفحص / بانتظار TUV».'],
    expired: ['المعدات ذات الشهادات المنتهية', 'Equipment with Expired Certificates', 'تاريخ انتهاء TUV المسجل سبق اليوم. المنع قائم إلى مراجعة موثقة من مسؤول مخوّل.'],
  };
  const [ta, te, sub] = titles[preset];
  const title = lang === 'ar' ? ta : te;

  const docCol = (k: DocKind): Col<Row> => ({
    key: `doc_${k}`,
    header: DOC_KIND_LABEL[k][lang],
    value: (r) => (r.slots[k].expiry ?? '') + (r.slots[k].hasFile ? '' : ` (${tr('لا يوجد مرفق', 'no file')})`),
    sortable: false,
    render: (r) => <div className="w-36" onClick={(e) => e.stopPropagation()}><DocBox equipmentId={r.v.e.id} np={r.v.e.np_number} slot={r.slots[k]} compact /></div>,
    filter: 'select',
    filterLabel: (x) => x || '—',
  });
  const stateCol = (k: DocKind): Col<Row> => ({
    key: `st_${k}`,
    header: `${tr('حالة', 'Status')} ${DOC_KIND_LABEL[k][lang]}`,
    value: (r) => EXPIRY_STATE_LABEL[r.slots[k].state][lang],
    render: (r) => <Badge tone={stateTone[r.slots[k].state]}>{expiryText(r.slots[k].days, lang)}</Badge>,
    filter: 'select',
  });

  const cols: Col<Row>[] = [
    { key: 'np', header: 'NP#', value: (r) => r.v.e.np_number, filter: 'text', render: (r) => <Link to={`/equipment/${r.v.e.id}`} className="num font-extrabold text-brand underline-offset-2 hover:underline" onClick={(e) => e.stopPropagation()}>{r.v.e.np_number}</Link> },
    { key: 'desc', header: tr('الوصف', 'Description'), value: (r) => r.v.e.description, filter: 'text', render: (r) => <div className="max-w-56"><div className="font-bold">{r.v.e.description}</div><div className="text-[11px] text-slate-500">{r.v.e.equipment_type}</div></div> },
    { key: 'loc', header: tr('آخر موقع معروف', 'Last known location'), value: (r) => (r.v.location.loc ? `${r.v.location.loc.place_text ?? r.v.site?.name ?? ''} ${r.v.location.loc.reported_at}` : tr('غير متوفر', 'Not available')), filter: 'text', render: (r) => <div className="max-w-52"><LastLocation v={r.v} /></div> },
    { key: 'exp', header: tr('انتهاء TUV', 'TUV expiry'), value: (r) => r.v.tuv.expiry, filter: 'text', render: (r) => <div className="space-y-0.5"><span className="num block">{r.v.tuv.expiry ? date(r.v.tuv.expiry) : '—'}</span><Countdown info={r.v.tuv} /></div> },
    { key: 'tuv', header: tr('حالة TUV', 'TUV status'), value: (r) => lbl(TUV_STATUS, r.v.tuv.status), filter: 'select', hideOnMobile: true },
    { key: 'ver', header: tr('التحقق من الشهادة', 'Certificate verification'), value: (r) => lbl(VERIFICATION, r.v.tuv.verification === 'none' ? 'not_independently_verified' : r.v.tuv.verification), filter: 'select', render: (r) => <VerificationBadge v={r.v.tuv.verification === 'none' ? 'not_independently_verified' : r.v.tuv.verification} /> },
    { key: 'insp', header: tr('الفحص', 'Inspection'), value: (r) => lbl(INSP_STATUS, r.v.inspection.status), filter: 'select', render: (r) => <InspBadge s={r.v.inspection.status} /> },
    { key: 'maint', header: tr('الصيانة', 'Maintenance'), value: (r) => lbl(MAINT_STATUS, r.v.maintenance.status), filter: 'select', render: (r) => <MaintBadge s={r.v.maintenance.status} /> },
    { key: 'avail', header: tr('الجاهزية التشغيلية', 'Operational readiness'), value: (r) => lbl(AVAILABILITY, r.v.availability), filter: 'select', render: (r) => <span className="flex flex-wrap gap-0.5"><AvailabilityBadge a={r.v.availability} />{r.v.readiness.level === 'blocked' && <ReadinessBadge v={r.v} />}</span> },
    { key: 'op', header: tr('الحالة التشغيلية المسجلة', 'Recorded status'), value: (r) => lbl(OP_STATUS, r.v.e.operational_status), filter: 'select', hideOnMobile: true },
    stateCol('registration'),
    docCol('registration'),
    stateCol('tuv_certificate'),
    docCol('tuv_certificate'),
    { key: 'act', header: tr('آخر نشاط', 'Last activity'), value: (r) => r.v.e.last_activity_at ?? '', render: (r) => <span className="text-xs">{r.v.e.last_activity_at ? ago(r.v.e.last_activity_at) : tr('لا يوجد', 'None')}</span>, hideOnMobile: true },
  ];
  if (preset === 'expired' || preset === 'needs-inspection') {
    cols.push({ key: 'action', header: tr('الإجراء المطلوب', 'Required action'), value: (r) => ACTION_TEXT[requiredActionKey(r.v.tuv)]?.[lang] ?? '', filter: 'select' });
  }

  const shown = visible ?? rows;
  const filterNote = [
    activeFilterCount(filter) ? tr(`فلاتر نشطة: ${activeFilterCount(filter)}`, `${activeFilterCount(filter)} active filters`) : '',
    q ? `${tr('بحث', 'Search')}: ${q}` : '',
    quick ? `${tr('الملخص', 'Summary')}: ${quick}` : '',
  ].filter(Boolean).join(' · ') || undefined;
  const deck = (kind: 'html' | 'pptx') => {
    const opts = { title, filterNote, rows: shown, lang, fileUrl };
    void (kind === 'html' ? openPresentation(opts) : exportPptx(opts));
  };

  return (
    <div>
      <PageTitle
        title={title}
        subtitle={sub}
        actions={can('edit_equipment') && <Button variant="brand" onClick={() => nav('/equipment/new')}><Plus className="h-4 w-4" />{tr('إضافة معدة', 'Add equipment')}</Button>}
      />
      {preset === 'ready' && <Notice tone="yellow" className="mb-3" title={tr('قرار الجاهزية', 'Readiness decision')}>{tr('الجاهزية تخضع لسياسات السلامة والتشغيل المعتمدة لدى الشركة، لا لتاريخ TUV وحده. أي معدة عليها ملاحظة سلامة حرجة مفتوحة تخرج من هذه القائمة فوراً.', 'Readiness follows the company safety and operating policies — not the TUV date alone. Equipment with an open critical safety observation leaves this list immediately.')}</Notice>}

      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input data-testid="eq-search" className="field h-11 ps-9 text-base" placeholder={tr('ابحث برقم NP# أو الوصف…', 'Search by NP# or description…')} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {can('export_reports') && (
          <>
            <Button variant="outline" onClick={() => deck('html')}><MonitorPlay className="h-4 w-4" />{tr('عرض تقديمي', 'Presentation')}</Button>
            <Button variant="outline" onClick={() => deck('pptx')}><Presentation className="h-4 w-4" />PowerPoint</Button>
          </>
        )}
      </div>

      <SummaryPanel rows={searched} quick={quick} setQuick={setQuick} />
      <FilterBar compact />

      {/* mobile: cards */}
      <div className="space-y-3 md:hidden" data-view="cards">
        <div className="text-xs font-bold text-slate-500">{tr(`${rows.length} معدة`, `${rows.length} equipment`)}</div>
        {rows.map((r) => <EquipmentCard key={r.v.e.id} r={r} />)}
        {rows.length === 0 && <Card className="p-6 text-center text-sm text-slate-500">{tr('لا توجد معدات مطابقة', 'No matching equipment')}</Card>}
      </div>

      {/* larger screens: table with a filter per column */}
      <Card className="hidden md:block" data-view="table">
        <DataTable
          columns={cols}
          rows={rows}
          rowKey={(r) => r.v.e.id}
          onRowClick={(r) => nav(`/equipment/${r.v.e.id}`)}
          exportName={`equipment-${preset}`}
          title={title}
          filtersNote={filterNote}
          canExport={can('export_reports')}
          onFiltered={setVisible}
          rowClass={(r) => (r.v.tuv.status === 'expired' ? 'bg-red-50/50' : undefined)}
        />
      </Card>
    </div>
  );
}

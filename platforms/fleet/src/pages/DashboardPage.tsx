import {
  AlertOctagon, Ban, CalendarClock, CheckCircle2, ClipboardCheck, Clock, FileQuestion, HelpCircle, MapPin, MapPinOff, PlayCircle, ShieldAlert, ShieldCheck, ShieldX, Truck, Wrench, X,
} from 'lucide-react';
import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useNavigate } from 'react-router-dom';
import { FilterBar } from '../components/shared/FilterBar';
import { KpiCard } from '../components/shared/Kpi';
import { AvailabilityBadge, Countdown, OpBadge, ReadinessBadge, TuvStatusBadge, bandColor } from '../components/shared/badges';
import { Badge, Card, CardHeader, Empty, PageTitle } from '../components/ui/ui';
import { useLang } from '../i18n';
import { AVAILABILITY, FRESHNESS, MAINT_STATUS } from '../i18n/labels';
import { todayInRiyadh } from '../lib/dates';
import { activeFilterCount, applyFilter, EMPTY_FILTER, type FleetFilter, type TuvFilter } from '../lib/filters';
import { computeKpis, type EquipmentView } from '../lib/readiness';
import { useApp } from '../store/AppProvider';
import { useFilters } from '../store/FilterContext';

const PALETTE = ['#1A3550', '#F37021', '#F59E0B', '#18A76B', '#E5484D', '#8B5CF6', '#64748B', '#0EA5E9'];

interface Slice { key: string; name: string; value: number; color: string }

export default function DashboardPage() {
  const { tr, lbl, num, lang } = useLang();
  const { views, db, now } = useApp();
  const { filter, filtered, patch, clear, setFilter } = useFilters();
  const nav = useNavigate();
  const k = useMemo(() => computeKpis(filtered), [filtered]);
  const n = activeFilterCount(filter);
  const toggleIn = <K extends keyof FleetFilter>(key: K, v: string) => patch({ [key]: (filter[key] as string[]).includes(v) ? (filter[key] as string[]).filter((x) => x !== v) : [...(filter[key] as string[]), v] } as Partial<FleetFilter>);
  const only = (p: Partial<FleetFilter>) => setFilter({ ...EMPTY_FILTER, ...p });

  const KPIS: Array<{ id: string; label: string; value: number; tone: 'navy' | 'green' | 'teal' | 'orange' | 'red' | 'darkred' | 'gray' | 'blue' | 'yellow'; icon: typeof Truck; hint?: string; set: Partial<FleetFilter>; active: boolean }> = [
    { id: 'total', label: tr('إجمالي المعدات', 'Total equipment'), value: k.total, tone: 'navy', icon: Truck, set: {}, active: n === 0 },
    { id: 'ready', label: tr('الجاهزة للعمل', 'Ready for work'), value: k.ready, tone: 'green', icon: CheckCircle2, hint: tr('متاحة + لا موانع', 'available + no blockers'), set: { availability: ['ready'] }, active: filter.availability.includes('ready') },
    { id: 'working', label: tr('المستخدمة حالياً', 'In use now'), value: k.working, tone: 'teal', icon: PlayCircle, set: { availability: ['working'] }, active: filter.availability.includes('working') },
    { id: 'stopped', label: tr('المتوقفة / غير الجاهزة', 'Stopped / not ready'), value: k.stopped, tone: 'red', icon: Ban, set: { availability: ['out_of_service', 'blocked'] }, active: filter.availability.includes('blocked') },
    { id: 'maint', label: tr('تحت الصيانة', 'Under maintenance'), value: k.maintenance, tone: 'orange', icon: Wrench, set: { availability: ['maintenance'] }, active: filter.availability.includes('maintenance') },
    { id: 'insp', label: tr('تحت الفحص', 'Under inspection'), value: k.inspection, tone: 'yellow', icon: ClipboardCheck, set: { availability: ['inspection'] }, active: filter.availability.includes('inspection') },
    { id: 'tuvValid', label: tr('TUV سارية (حسب تاريخ المصدر)', 'TUV valid (by source date)'), value: k.tuvValid, tone: 'green', icon: ShieldCheck, hint: tr('لم يتم التحقق منها مستقلاً', 'not independently verified'), set: { tuv: ['valid'] }, active: filter.tuv.includes('valid') },
    { id: 'tuvExp', label: tr('TUV منتهية', 'TUV expired'), value: k.tuvExpired, tone: 'darkred', icon: ShieldX, set: { tuv: ['expired'] }, active: filter.tuv.includes('expired') },
    { id: 'e30', label: tr('تنتهي خلال 30 يوماً', 'Expiring ≤ 30 days'), value: k.exp30, tone: 'red', icon: CalendarClock, set: { tuv: ['exp30'] }, active: filter.tuv.includes('exp30') },
    { id: 'e60', label: tr('تنتهي خلال 60 يوماً', 'Expiring ≤ 60 days'), value: k.exp60, tone: 'orange', icon: CalendarClock, set: { tuv: ['exp60'] }, active: filter.tuv.includes('exp60') },
    { id: 'e90', label: tr('تنتهي خلال 90 يوماً', 'Expiring ≤ 90 days'), value: k.exp90, tone: 'yellow', icon: CalendarClock, set: { tuv: ['exp90'] }, active: filter.tuv.includes('exp90') },
    { id: 'norec', label: tr('دون سجل TUV واضح', 'No clear TUV record'), value: k.noRecord, tone: 'gray', icon: FileQuestion, set: { tuv: ['no_record'] }, active: filter.tuv.includes('no_record') },
    { id: 'unver', label: tr('شهادات لم يتم التحقق منها', 'Certificates not verified'), value: k.notVerified, tone: 'blue', icon: ShieldAlert, set: { tuv: ['verification_required'] }, active: filter.tuv.includes('verification_required') },
    { id: 'locOk', label: tr('لها موقع حديث', 'Recent location'), value: k.recentLocation, tone: 'green', icon: MapPin, set: { freshness: ['recent'] }, active: filter.freshness.includes('recent') },
    { id: 'locStale', label: tr('موقع لم يتحدث منذ فترة', 'Stale location'), value: k.staleLocation, tone: 'orange', icon: MapPinOff, hint: tr(`+ ${num(k.unknownLocation)} بلا موقع مسجل`, `+ ${num(k.unknownLocation)} with no location`), set: { freshness: ['stale'] }, active: filter.freshness.includes('stale') },
    { id: 'urgent', label: tr('تحتاج إجراءً عاجلاً', 'Need urgent action'), value: k.urgent, tone: 'red', icon: AlertOctagon, set: { urgent: true }, active: filter.urgent },
  ];

  /* ---------- chart data (all computed from the filtered set) ---------- */
  const byType: Slice[] = useMemo(() => group(filtered, (v) => v.e.equipment_type).map(([name, value], i) => ({ key: name, name, value, color: PALETTE[i % PALETTE.length] })), [filtered]);
  const tuvStatus: Slice[] = useMemo(() => {
    const c = (f: (v: EquipmentView) => boolean) => filtered.filter(f).length;
    return [
      { key: 'on_track', name: tr('سارية (>90 يوماً)', 'Valid (>90 d)'), value: c((v) => v.tuv.status === 'valid'), color: bandColor.green },
      { key: 'expiring_soon', name: tr('تنتهي قريباً', 'Expiring soon'), value: c((v) => v.tuv.status === 'expiring_soon'), color: bandColor.orange },
      { key: 'expired', name: tr('منتهية', 'Expired'), value: c((v) => v.tuv.status === 'expired'), color: bandColor.darkred },
      { key: 'no_record', name: tr('بلا سجل', 'No record'), value: c((v) => v.tuv.status === 'no_record'), color: bandColor.gray },
    ];
  }, [filtered, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const avail: Slice[] = useMemo(() => group(filtered, (v) => v.availability).map(([key, value]) => ({ key, name: lbl(AVAILABILITY, key), value, color: { working: '#F37021', ready: '#18A76B', blocked: '#E5484D', maintenance: '#F59E0B', inspection: '#EAB308', out_of_service: '#7F1D1D', unknown: '#94A3B8' }[key] ?? '#94A3B8' })), [filtered, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const byProject: Slice[] = useMemo(() => group(filtered, (v) => v.e.project_id ?? 'none').map(([key, value], i) => ({ key, name: key === 'none' ? tr('بدون مشروع', 'No project') : (db.projects.find((p) => p.id === key)?.name ?? key), value, color: PALETTE[i % PALETTE.length] })), [filtered, db.projects, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const byDriver: Slice[] = useMemo(() => group(filtered, (v) => v.e.assigned_driver_id ?? 'none').slice(0, 10).map(([key, value], i) => ({ key, name: key === 'none' ? tr('غير مسندة', 'Unassigned') : (db.drivers.find((d) => d.id === key)?.full_name ?? key), value, color: key === 'none' ? '#94A3B8' : PALETTE[i % PALETTE.length] })), [filtered, db.drivers, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const maint: Slice[] = useMemo(() => group(filtered, (v) => v.maintenance.status).map(([key, value]) => ({ key, name: lbl(MAINT_STATUS, key), value, color: { overdue: '#E5484D', in_progress: '#F59E0B', due_soon: '#EAB308', ok: '#18A76B', unknown: '#94A3B8' }[key] ?? '#94A3B8' })), [filtered, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const loc: Slice[] = useMemo(() => group(filtered, (v) => v.location.freshness).map(([key, value]) => ({ key, name: lbl(FRESHNESS, key), value, color: { recent: '#18A76B', stale: '#F59E0B', unknown: '#94A3B8' }[key] ?? '#94A3B8' })), [filtered, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const schedule = useMemo(() => {
    const months = new Map<string, { month: string; tuv: number; insp: number }>();
    const bucket = (ymd: string) => {
      const key = ymd.slice(0, 7);
      if (!months.has(key)) months.set(key, { month: key, tuv: 0, insp: 0 });
      return months.get(key)!;
    };
    for (const v of filtered) {
      if (v.tuv.expiry) bucket(v.tuv.expiry).tuv++;
      if (v.inspection.next) bucket(v.inspection.next).insp++;
    }
    return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
  }, [filtered]);

  const trend = useMemo(() => {
    const days: string[] = [];
    for (let i = 13; i >= 0; i--) days.push(todayInRiyadh(new Date(now.getTime() - i * 86_400_000)));
    const cnt = new Map(days.map((d) => [d, 0]));
    const inc = (d: string) => cnt.has(d) && cnt.set(d, cnt.get(d)! + 1);
    db.daily_equipment_status.forEach((d) => inc(d.status_date));
    db.equipment_locations.forEach((l) => inc(todayInRiyadh(new Date(l.reported_at))));
    db.equipment_status_history.forEach((h) => inc(todayInRiyadh(new Date(h.changed_at))));
    return days.map((d) => ({ day: d.slice(5), updates: cnt.get(d)! }));
  }, [db.daily_equipment_status, db.equipment_locations, db.equipment_status_history, now]);
  const trendTotal = trend.reduce((a, b) => a + b.updates, 0);

  const drill = n > 0 ? filtered : views.filter((v) => v.urgent);
  const drillTitle = n > 0 ? tr(`المعدات المرتبطة بالاختيار الحالي (${num(filtered.length)})`, `Equipment matching the current selection (${num(filtered.length)})`) : tr(`المعدات التي تحتاج إجراءً عاجلاً (${num(drill.length)})`, `Equipment needing urgent action (${num(drill.length)})`);

  
  return (
    <div>
      <PageTitle title="Executive Fleet Dashboard" subtitle={tr('الموقف الحقيقي للمعدات الآن — كل الأرقام محسوبة ديناميكياً من السجلات وتاريخ اليوم بتوقيت الرياض', 'Live fleet position — every number is computed from the records and today\'s date (Asia/Riyadh)')} />
      <FilterBar compact />

      {n > 0 && (
        <div className="no-print mb-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-slate-500">{tr(`عرض ${num(filtered.length)} من ${num(views.length)} معدة`, `Showing ${num(filtered.length)} of ${num(views.length)} equipment`)}</span>
          <button className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2 py-0.5 font-bold text-danger" onClick={clear}><X className="h-3 w-3" />{tr('مسح الاختيار', 'Clear selection')}</button>
        </div>
      )}

      {views.length === 0 && <Card className="mb-4"><Empty title={tr('لا توجد معدات بعد', 'No equipment yet')} hint={tr('استورد ملف Excel من «مركز استيراد Excel» أو أضف معدة يدوياً.', 'Import an Excel file from the Import Center or add equipment manually.')} /></Card>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {KPIS.map((x) => <KpiCard key={x.id} label={x.label} value={num(x.value)} tone={x.tone} icon={x.icon} hint={x.hint} active={x.active && n > 0} onClick={() => only(x.set)} />)}
      </div>

      <DimensionsCard views={filtered} />

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <ChartCard title={tr('توزيع المعدات حسب النوع', 'Equipment distribution by type')} empty={byType.length === 0}>
          <DonutChart data={byType} onSelect={(key) => toggleIn('types', key)} selected={filter.types} />
        </ChartCard>
        <ChartCard title={tr('حالة شهادات TUV (حسب التاريخ المسجل)', 'TUV expiry status (recorded date)')} empty={filtered.length === 0}>
          <BarSlices data={tuvStatus} onSelect={(key) => toggleIn('tuv', key as TuvFilter)} selected={filter.tuv} />
        </ChartCard>
        <ChartCard title={tr('جاهزية المعدات للعمل', 'Equipment availability')} empty={avail.length === 0}>
          <DonutChart data={avail} onSelect={(key) => toggleIn('availability', key)} selected={filter.availability} />
        </ChartCard>
        <ChartCard title={tr('المعدات حسب المشروع', 'Equipment by project')} empty={byProject.length === 0}>
          <BarSlices data={byProject} onSelect={(key) => toggleIn('projects', key)} selected={filter.projects} />
        </ChartCard>
        <ChartCard title={tr('المعدات حسب السائق', 'Equipment by driver')} empty={byDriver.length === 0} note={db.drivers.length === 0 ? tr('لم تُسجَّل سائقون بعد — كل المعدات غير مسندة', 'No drivers registered yet — all equipment unassigned') : undefined}>
          <BarSlices data={byDriver} onSelect={(key) => toggleIn('drivers', key)} selected={filter.drivers} />
        </ChartCard>
        <ChartCard title={tr('جدول الفحص (انتهاء TUV / الفحص الدوري حسب الشهر)', 'Inspection schedule (TUV expiry / periodic due by month)')} empty={schedule.length === 0}>
          <div className="h-64" dir="ltr">
            <ResponsiveContainer>
              <BarChart data={schedule} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="tuv" name={tr('انتهاء TUV', 'TUV expiry')} fill="#1A3550" maxBarSize={40} radius={[4, 4, 0, 0]} cursor="pointer" onClick={(d: unknown) => { const m = (d as { payload?: { month?: string } }).payload?.month; if (m) { const [y, mo] = m.split('-').map(Number); const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); only({ expiryFrom: `${m}-01`, expiryTo: `${m}-${String(last).padStart(2, '0')}` }); } }} />
                <Bar dataKey="insp" name={tr('فحص دوري مستحق', 'Periodic inspection due')} fill="#F37021" maxBarSize={40} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
        <ChartCard title={tr('حالة الصيانة', 'Maintenance status')} empty={maint.length === 0} note={maint.length === 1 && maint[0].key === 'unknown' ? tr('لا توجد سجلات صيانة بعد — الحالة «لا توجد بيانات» وليست «سليمة».', 'No maintenance records yet — status is "no data", not "OK".') : undefined}>
          <BarSlices data={maint} onSelect={(key) => toggleIn('maintenance', key)} selected={filter.maintenance} />
        </ChartCard>
        <ChartCard title={tr('تغطية مواقع المعدات', 'Equipment location coverage')} empty={loc.length === 0}>
          <DonutChart data={loc} onSelect={(key) => toggleIn('freshness', key)} selected={filter.freshness} />
        </ChartCard>
        <ChartCard title={tr('اتجاه التحديثات (آخر 14 يوماً)', 'Updates trend (last 14 days)')} empty={false} note={trendTotal === 0 ? tr('لا توجد تحديثات مسجلة (موقف يومي / موقع / تغيير حالة) في هذه الفترة.', 'No updates (daily status / location / status change) recorded in this period.') : undefined}>
          <div className="h-64" dir="ltr">
            <ResponsiveContainer>
              <LineChart data={trend} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Line type="monotone" dataKey="updates" name={tr('تحديثات', 'Updates')} stroke="#F37021" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <Card className="mt-4">
        <CardHeader title={drillTitle} subtitle={n > 0 ? undefined : tr('اضغط أي مؤشر أو شريحة في الرسوم لتصفية كل اللوحة', 'Click any KPI or chart segment to filter the whole dashboard')} />
        {drill.length === 0 ? (
          <Empty title={tr('لا توجد معدات تحتاج إجراءً عاجلاً', 'Nothing needs urgent action')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>NP#</th><th>{tr('الوصف', 'Description')}</th><th>{tr('الحالة التشغيلية', 'Status')}</th><th>{tr('الجاهزية', 'Availability')}</th><th>{tr('TUV', 'TUV')}</th><th>{tr('الأيام', 'Days')}</th><th>{tr('الموانع', 'Blockers')}</th></tr></thead>
              <tbody>
                {drill.slice(0, 50).map((v) => (
                  <tr key={v.e.id} className="cursor-pointer" onClick={() => nav(`/equipment/${v.e.id}`)}>
                    <td className="num font-bold">{v.e.np_number}</td>
                    <td>{v.e.description}</td>
                    <td><OpBadge status={v.e.operational_status} /></td>
                    <td><AvailabilityBadge a={v.availability} /></td>
                    <td><TuvStatusBadge info={v.tuv} /></td>
                    <td><Countdown info={v.tuv} /></td>
                    <td><ReadinessBadge v={v} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {drill.length > 50 && <div className="px-4 py-2 text-xs text-slate-500">{tr('عرض أول 50 — استخدم «جميع المعدات» للقائمة الكاملة.', 'Showing first 50 — use "All Equipment" for the full list.')}</div>}
          </div>
        )}
      </Card>
    </div>
  );
}

function keyOf(d: unknown): string {
  const x = d as { payload?: { key?: string }; key?: unknown };
  return x.payload?.key ?? (typeof x.key === 'string' ? x.key : '');
}

function group(views: EquipmentView[], key: (v: EquipmentView) => string): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const v of views) m.set(key(v), (m.get(key(v)) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function ChartCard({ title, children, empty, note }: { title: string; children: React.ReactNode; empty: boolean; note?: string }) {
  const { tr } = useLang();
  return (
    <Card>
      <CardHeader title={title} />
      <div className="p-3">
        {empty ? <Empty title={tr('لا توجد بيانات', 'No data')} /> : children}
        {note && <p className="mt-1 text-[11px] text-slate-500">{note}</p>}
      </div>
    </Card>
  );
}

function DonutChart({ data, onSelect, selected }: { data: Slice[]; onSelect: (k: string) => void; selected: string[] }) {
  const total = data.reduce((a, b) => a + b.value, 0);
  return (
    <div className="h-64" dir="ltr">
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="52%" outerRadius="80%" paddingAngle={2} cursor="pointer" onClick={(d: unknown) => onSelect(keyOf(d))} label={({ value }: { value?: number }) => String(value ?? '')} labelLine={false}>
            {data.map((s) => <Cell key={s.key} fill={s.color} stroke={selected.includes(s.key) ? '#0F2537' : '#fff'} strokeWidth={selected.includes(s.key) ? 3 : 1} />)}
          </Pie>
          <Tooltip formatter={(v, name) => [`${v} (${total ? Math.round((Number(v) / total) * 100) : 0}%)`, String(name)]} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

function BarSlices({ data, onSelect, selected }: { data: Slice[]; onSelect: (k: string) => void; selected: string[] }) {
  return (
    <div className="h-64" dir="ltr">
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 18, left: 4, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
          <YAxis type="category" dataKey="name" width={112} tick={{ fontSize: 10 }} />
          <Tooltip />
          <Bar dataKey="value" maxBarSize={34} radius={[0, 4, 4, 0]} cursor="pointer" onClick={(d: unknown) => onSelect(keyOf(d))} label={{ position: 'right', fontSize: 11 }}>
            {data.map((s) => <Cell key={s.key} fill={s.color} stroke={selected.includes(s.key) ? '#0F2537' : 'none'} strokeWidth={2} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** The five independent dimensions — never merged into one "OK/NOT OK" flag. */
function DimensionsCard({ views }: { views: EquipmentView[] }) {
  const { tr, lbl, num } = useLang();
  const count = (f: (v: EquipmentView) => string) => group(views, f);
  const rows: Array<{ title: string; hint: string; items: Array<[string, number]>; tone: (k: string) => 'green' | 'yellow' | 'orange' | 'red' | 'darkred' | 'gray' | 'blue'; label: (k: string) => string }> = [
    { title: 'TUV Expiry Status', hint: tr('من تاريخ السجل فقط', 'from recorded date only'), items: count((v) => v.tuv.status), tone: (k) => ({ valid: 'green', expiring_soon: 'orange', expired: 'darkred', no_record: 'gray' }[k] as 'green'), label: (k) => ({ valid: tr('سارية', 'Valid'), expiring_soon: tr('تنتهي قريباً', 'Expiring soon'), expired: tr('منتهية', 'Expired'), no_record: tr('بلا سجل', 'No record') }[k] ?? k) },
    { title: 'Certificate Verification', hint: tr('مستقل عن التاريخ', 'independent of the date'), items: count((v) => v.tuv.verification), tone: (k) => (k === 'verified_by_reviewer' ? 'green' : k === 'verification_failed' ? 'red' : k === 'none' ? 'gray' : 'blue'), label: (k) => ({ not_independently_verified: tr('لم يُتحقق مستقلاً', 'Not independently verified'), verification_required: tr('يتطلب التحقق', 'Verification required'), verified_by_reviewer: tr('تم التحقق', 'Verified'), verification_failed: tr('فشل التحقق', 'Failed'), none: tr('لا شهادة', 'No certificate') }[k] ?? k) },
    { title: 'Inspection Status', hint: tr('الفحص الدوري', 'periodic inspection'), items: count((v) => v.inspection.status), tone: (k) => (k === 'overdue' || k === 'failed' ? 'red' : k === 'due_soon' ? 'yellow' : k === 'ok' ? 'green' : 'gray'), label: (k) => ({ overdue: tr('متأخر', 'Overdue'), due_soon: tr('قريب', 'Due soon'), failed: tr('غير ناجح', 'Failed'), ok: tr('منتظم', 'On schedule'), no_data: tr('لا بيانات', 'No data') }[k] ?? k) },
    { title: 'Maintenance Status', hint: tr('سجلات الصيانة', 'maintenance records'), items: count((v) => v.maintenance.status), tone: (k) => (k === 'overdue' ? 'red' : k === 'in_progress' ? 'orange' : k === 'due_soon' ? 'yellow' : k === 'ok' ? 'green' : 'gray'), label: (k) => lbl(MAINT_STATUS, k) },
    { title: 'Operational Availability', hint: tr('الجاهزية الفعلية بعد كل القواعد', 'effective, after all rules'), items: count((v) => v.availability), tone: (k) => ({ working: 'green', ready: 'green', blocked: 'red', maintenance: 'orange', inspection: 'yellow', out_of_service: 'darkred', unknown: 'gray' }[k] as 'green'), label: (k) => lbl(AVAILABILITY, k) },
  ];
  return (
    <Card className="mt-4">
      <CardHeader title={tr('الفصل بين خمسة مؤشرات مستقلة', 'Five independent dimensions')} subtitle={tr('المعدة لا تُعد «جاهزة» لمجرد أن تاريخ TUV لم ينتهِ', 'Equipment is never "ready" just because the TUV date has not expired')} />
      <div className="grid grid-cols-1 gap-x-6 gap-y-3 p-4 md:grid-cols-2 xl:grid-cols-5">
        {rows.map((r) => (
          <div key={r.title}>
            <div className="text-xs font-extrabold">{r.title}</div>
            <div className="mb-1.5 text-[10px] text-slate-400">{r.hint}</div>
            <div className="flex flex-wrap gap-1">
              {r.items.length === 0 && <Badge tone="gray">—</Badge>}
              {r.items.map(([k, v]) => <Badge key={k} tone={r.tone(k)}>{r.label(k)}: {num(v)}</Badge>)}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

void HelpCircle; void Clock; void applyFilter;

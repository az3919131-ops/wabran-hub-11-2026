import { Bookmark, ChevronDown, Filter, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../../i18n';
import { AVAILABILITY, FRESHNESS, INSP_STATUS, LOC_SOURCE, MAINT_STATUS, OP_STATUS } from '../../i18n/labels';
import { EMPTY_FILTER, activeFilterCount, distinct, type FleetFilter, type TuvFilter } from '../../lib/filters';
import { useApp } from '../../store/AppProvider';
import { useFilters } from '../../store/FilterContext';
import { Button, Card, Input, Select, cn, useToast } from '../ui/ui';

export function MultiSelect({ label, options, value, onChange }: { label: string; options: Array<{ value: string; label: string }>; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const { tr } = useLang();
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} className={cn('field flex items-center justify-between gap-2 text-start', value.length && 'border-teal bg-teal/5')} aria-expanded={open}>
        <span className="truncate">{label}{value.length ? ` (${value.length})` : ''}</span>
        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
      </button>
      {open && (
        <div className="absolute start-0 z-30 mt-1 w-64 max-w-[85vw] rounded-lg border border-slate-200 bg-white p-2 shadow-xl">
          {options.length > 7 && <Input placeholder={tr('بحث…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} className="mb-2 h-8" />}
          <div className="max-h-56 space-y-0.5 overflow-y-auto">
            {shown.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-slate-50">
                <input type="checkbox" className="accent-teal" checked={value.includes(o.value)} onChange={() => onChange(value.includes(o.value) ? value.filter((v) => v !== o.value) : [...value, o.value])} />
                <span className="truncate">{o.label}</span>
              </label>
            ))}
            {shown.length === 0 && <div className="px-2 py-2 text-xs text-slate-400">—</div>}
          </div>
          {value.length > 0 && (
            <button className="mt-1 w-full rounded px-2 py-1 text-start text-xs font-bold text-danger hover:bg-danger/5" onClick={() => onChange([])}>
              {tr('مسح الاختيار', 'Clear selection')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const TUV_OPTS: Array<{ v: TuvFilter; ar: string; en: string }> = [
  { v: 'valid', ar: 'سارية (حسب التاريخ)', en: 'TUV Valid' },
  { v: 'expired', ar: 'منتهية', en: 'TUV Expired' },
  { v: 'exp30', ar: 'تنتهي خلال 30 يوماً', en: 'Expiring ≤ 30 days' },
  { v: 'exp60', ar: 'تنتهي خلال 60 يوماً', en: 'Expiring ≤ 60 days' },
  { v: 'exp90', ar: 'تنتهي خلال 90 يوماً', en: 'Expiring ≤ 90 days' },
  { v: 'no_record', ar: 'لا يوجد سجل', en: 'No Record' },
  { v: 'verification_required', ar: 'يتطلب التحقق', en: 'Verification Required' },
  { v: 'verification_failed', ar: 'فشل التحقق', en: 'Verification Failed' },
];

export function FilterBar({ show = ['equipment', 'inspection', 'operational', 'driver', 'location'], compact = false }: { show?: Array<'equipment' | 'inspection' | 'operational' | 'driver' | 'location'>; compact?: boolean }) {
  const { tr, lbl } = useLang();
  const { views, db, user } = useApp();
  const { filter, setFilter, patch, clear } = useFilters();
  const { save, remove } = useApp();
  const { toast } = useToast();
  const [open, setOpen] = useState(!compact);
  const [saveName, setSaveName] = useState('');
  const n = activeFilterCount(filter);

  const types = useMemo(() => distinct(views, (v) => v.e.equipment_type), [views]);
  const mans = useMemo(() => distinct(views, (v) => v.e.manufacturer ?? '—'), [views]);
  const models = useMemo(() => distinct(views, (v) => v.e.model ?? '—'), [views]);
  const saved = db.saved_filters.filter((s) => s.scope === 'fleet' && s.owner === user?.email);
  const opt = (m: Record<string, { ar: string; en: string }>) => Object.keys(m).map((k) => ({ value: k, label: lbl(m, k) }));
  const strOpts = (xs: string[]) => xs.map((x) => ({ value: x, label: x }));

  return (
    <Card className="no-print mb-4 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input className="ps-8" placeholder={tr('بحث: رقم NP، الوصف، السائق، المشروع…', 'Search NP, description, driver, project…')} value={filter.q} onChange={(e) => patch({ q: e.target.value })} aria-label="search" />
        </div>
        <Button variant="outline" onClick={() => setOpen((o) => !o)}>
          <Filter className="h-4 w-4" />
          {tr('فلاتر متقدمة', 'Advanced filters')}
          {n > 0 && <span className="rounded-full bg-teal px-1.5 text-[10px] text-white">{n}</span>}
        </Button>
        {saved.length > 0 && (
          <Select className="w-44" value="" onChange={(e) => { const s = saved.find((x) => x.id === e.target.value); if (s) setFilter({ ...EMPTY_FILTER, ...(s.filter as Partial<FleetFilter>) }); }} aria-label="saved filters">
            <option value="">{tr('فلاتر محفوظة…', 'Saved filters…')}</option>
            {saved.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        )}
        {n > 0 && (
          <Button variant="ghost" onClick={clear}>
            <X className="h-4 w-4" />
            {tr('مسح الكل', 'Clear all')}
          </Button>
        )}
      </div>

      {open && (
        <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
          {show.includes('equipment') && (
            <Group title={tr('المعدة', 'Equipment')}>
              <Input placeholder="NP#" value={filter.np} onChange={(e) => patch({ np: e.target.value })} aria-label="NP number" />
              <MultiSelect label={tr('نوع المعدة', 'Type')} options={strOpts(types)} value={filter.types} onChange={(v) => patch({ types: v })} />
              <MultiSelect label={tr('الشركة المصنعة', 'Manufacturer')} options={strOpts(mans)} value={filter.manufacturers} onChange={(v) => patch({ manufacturers: v })} />
              <MultiSelect label={tr('الموديل', 'Model')} options={strOpts(models)} value={filter.models} onChange={(v) => patch({ models: v })} />
              <Input placeholder={tr('رقم اللوحة', 'Plate number')} value={filter.plate} onChange={(e) => patch({ plate: e.target.value })} />
              <MultiSelect label={tr('المشروع', 'Project')} options={[{ value: 'none', label: tr('— بدون مشروع', '— No project') }, ...db.projects.map((p) => ({ value: p.id, label: p.name }))]} value={filter.projects} onChange={(v) => patch({ projects: v })} />
              <MultiSelect label={tr('الموقع', 'Site')} options={[{ value: 'none', label: tr('— بدون موقع', '— No site') }, ...db.sites.map((p) => ({ value: p.id, label: p.name }))]} value={filter.sites} onChange={(v) => patch({ sites: v })} />
            </Group>
          )}
          {show.includes('inspection') && (
            <Group title={tr('الفحص وشهادات TUV', 'Inspection / TUV')}>
              <MultiSelect label={tr('حالة TUV', 'TUV status')} options={TUV_OPTS.map((o) => ({ value: o.v, label: tr(o.ar, o.en) }))} value={filter.tuv} onChange={(v) => patch({ tuv: v as TuvFilter[] })} />
              <MultiSelect label={tr('الفحص الدوري', 'Periodic inspection')} options={opt(INSP_STATUS)} value={filter.inspection} onChange={(v) => patch({ inspection: v as FleetFilter['inspection'] })} />
              <MultiSelect label={tr('الصيانة', 'Maintenance')} options={['overdue', 'in_progress', 'due_soon', 'ok', 'unknown'].map((k) => ({ value: k, label: lbl(MAINT_STATUS, k) }))} value={filter.maintenance} onChange={(v) => patch({ maintenance: v as FleetFilter['maintenance'] })} />
              <label className="flex items-center gap-2 text-xs"><span className="w-10 shrink-0 font-bold text-slate-500">{tr('من', 'From')}</span><Input type="date" value={filter.expiryFrom} onChange={(e) => patch({ expiryFrom: e.target.value })} aria-label="expiry from" /></label>
              <label className="flex items-center gap-2 text-xs"><span className="w-10 shrink-0 font-bold text-slate-500">{tr('إلى', 'To')}</span><Input type="date" value={filter.expiryTo} onChange={(e) => patch({ expiryTo: e.target.value })} aria-label="expiry to" /></label>
            </Group>
          )}
          {show.includes('operational') && (
            <Group title={tr('التشغيل', 'Operational')}>
              <MultiSelect label={tr('الحالة التشغيلية', 'Operational status')} options={opt(OP_STATUS)} value={filter.op} onChange={(v) => patch({ op: v as FleetFilter['op'] })} />
              <MultiSelect label={tr('الجاهزية الفعلية', 'Effective availability')} options={opt(AVAILABILITY)} value={filter.availability} onChange={(v) => patch({ availability: v as FleetFilter['availability'] })} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-teal" checked={filter.notUpdatedToday} onChange={(e) => patch({ notUpdatedToday: e.target.checked })} />{tr('لم تُحدَّث اليوم', 'Not updated today')}</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-teal" checked={filter.urgent} onChange={(e) => patch({ urgent: e.target.checked })} />{tr('تحتاج إجراءً عاجلاً', 'Needs urgent action')}</label>
            </Group>
          )}
          {show.includes('driver') && (
            <Group title={tr('السائق', 'Driver')}>
              <MultiSelect label={tr('السائق', 'Driver')} options={[{ value: 'none', label: tr('— غير مسندة', '— Unassigned') }, ...db.drivers.map((d) => ({ value: d.id, label: `${d.full_name}${d.employee_number ? ` (${d.employee_number})` : ''}` }))]} value={filter.drivers} onChange={(v) => patch({ drivers: v })} />
            </Group>
          )}
          {show.includes('location') && (
            <Group title={tr('الموقع', 'Location')}>
              <MultiSelect label={tr('حداثة الموقع', 'Freshness')} options={opt(FRESHNESS)} value={filter.freshness} onChange={(v) => patch({ freshness: v as FleetFilter['freshness'] })} />
              <MultiSelect label={tr('مصدر الموقع', 'Source')} options={opt(LOC_SOURCE)} value={filter.locationSources} onChange={(v) => patch({ locationSources: v as FleetFilter['locationSources'] })} />
              <label className="flex items-center gap-2 text-xs"><span className="w-10 shrink-0 font-bold text-slate-500">{tr('نشاط من', 'Last upd. from')}</span><Input type="date" value={filter.lastUpdateFrom} onChange={(e) => patch({ lastUpdateFrom: e.target.value })} /></label>
              <label className="flex items-center gap-2 text-xs"><span className="w-10 shrink-0 font-bold text-slate-500">{tr('إلى', 'To')}</span><Input type="date" value={filter.lastUpdateTo} onChange={(e) => patch({ lastUpdateTo: e.target.value })} /></label>
            </Group>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <Bookmark className="h-4 w-4 text-slate-400" />
            <Input className="w-44" placeholder={tr('اسم الفلتر للحفظ', 'Name to save')} value={saveName} onChange={(e) => setSaveName(e.target.value)} />
            <Button size="sm" variant="secondary" disabled={!saveName.trim() || n === 0} onClick={async () => { await save('saved_filters', { scope: 'fleet', name: saveName.trim(), filter: filter as unknown as Record<string, unknown>, owner: user?.email ?? null }); setSaveName(''); toast(tr('تم حفظ الفلتر', 'Filter saved')); }}>
              {tr('حفظ الفلتر الحالي', 'Save current filter')}
            </Button>
            {saved.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1 rounded-full bg-navy-50 px-2 py-0.5 text-xs">
                <button onClick={() => setFilter({ ...EMPTY_FILTER, ...(s.filter as Partial<FleetFilter>) })} className="font-bold">{s.name}</button>
                <button aria-label="delete saved filter" onClick={() => void remove('saved_filters', s.id)}><Trash2 className="h-3 w-3 text-danger" /></button>
              </span>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div>
    <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-slate-400">{title}</div>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
  </div>
);

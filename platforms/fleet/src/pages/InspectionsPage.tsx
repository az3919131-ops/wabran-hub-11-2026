import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DataTable, type Col } from '../components/shared/DataTable';
import { FilterBar } from '../components/shared/FilterBar';
import { InspBadge } from '../components/shared/badges';
import { Badge, Button, Card, CardHeader, Empty, Field, Input, Modal, Notice, PageTitle, Select, Tabs, Textarea, useToast } from '../components/ui/ui';
import { useLang } from '../i18n';
import { CHECK_ITEM, INSP_KIND, INSP_RESULT } from '../i18n/labels';
import { DAILY_CHECK_ITEMS, DEFAULT_CHECKLISTS, FALLBACK_CHECKLIST } from '../lib/equipmentText';
import type { EquipmentView } from '../lib/readiness';
import { useApp } from '../store/AppProvider';
import { useFilters } from '../store/FilterContext';

type Tab = 'schedule' | 'calendar' | 'daily' | 'templates';
const CRITICAL_ITEMS = ['brakes', 'lifting_system', 'safety_devices', 'hydraulics', 'seat_belts'];

export default function InspectionsPage() {
  const { tr, date, lbl, lang } = useLang();
  const { db, save, can, user, now } = useApp();
  const { filtered } = useFilters();
  const { toast } = useToast();
  const nav = useNavigate();
  const [tab, setTab] = useState<Tab>('schedule');
  const [addFor, setAddFor] = useState<string | null>(null);
  const [month, setMonth] = useState(() => now.toISOString().slice(0, 7));

  const cols: Col<EquipmentView>[] = [
    { key: 'np', header: 'NP#', value: (v) => v.e.np_number, render: (v) => <Link className="num font-bold text-brand" to={`/equipment/${v.e.id}`}>{v.e.np_number}</Link> },
    { key: 'd', header: tr('الوصف', 'Description'), value: (v) => v.e.description },
    { key: 's', header: tr('حالة الفحص الدوري', 'Periodic inspection'), value: (v) => v.inspection.status, render: (v) => <InspBadge s={v.inspection.status} /> },
    { key: 'l', header: tr('آخر فحص', 'Last'), value: (v) => v.inspection.last, render: (v) => (v.inspection.last ? date(v.inspection.last) : '—') },
    { key: 'n', header: tr('الفحص القادم', 'Next due'), value: (v) => v.inspection.next, render: (v) => (v.inspection.next ? date(v.inspection.next) : '—') },
    { key: 'tuv', header: tr('انتهاء TUV', 'TUV expiry'), value: (v) => v.tuv.expiry, render: (v) => <span className="num">{v.tuv.expiry ?? '—'}</span> },
    { key: 'a', header: '', sortable: false, noExport: true, value: () => '', render: (v) => can('manage_inspections') ? <Button size="sm" variant="outline" onClick={() => setAddFor(v.e.id)}><Plus className="h-3.5 w-3.5" />{tr('فحص', 'Inspection')}</Button> : null },
  ];

  /* ---- calendar ---- */
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = first.getUTCDay(); // Sunday-first
  const events = useMemo(() => {
    const map = new Map<string, Array<{ id: string; np: string; kind: 'tuv' | 'insp' | 'maint' }>>();
    const add = (d: string | null | undefined, id: string, np: string, kind: 'tuv' | 'insp' | 'maint') => { if (d && d.startsWith(month)) map.set(d, [...(map.get(d) ?? []), { id, np, kind }]); };
    for (const v of filtered) { add(v.tuv.expiry, v.e.id, v.e.np_number, 'tuv'); add(v.inspection.next, v.e.id, v.e.np_number, 'insp'); add(v.maintenance.next, v.e.id, v.e.np_number, 'maint'); }
    return map;
  }, [filtered, month]);
  const shift = (d: number) => { const dt = new Date(Date.UTC(y, m - 1 + d, 1)); setMonth(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`); };
  const wd = lang === 'ar' ? ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const tone = { tuv: 'bg-brand text-white', insp: 'bg-teal text-white', maint: 'bg-warning text-white' };

  return (
    <div>
      <PageTitle title={tr('الفحص الدوري', 'Periodic Inspection')} subtitle={tr('جدول الفحص، التقويم، نموذج الفحص اليومي حسب نوع المعدة', 'Inspection schedule, calendar and the per-type daily inspection form')} />
      <FilterBar compact show={['equipment', 'inspection', 'operational']} />
      <Tabs<Tab> value={tab} onChange={setTab} items={[{ id: 'schedule', label: tr('الجدول', 'Schedule') }, { id: 'calendar', label: tr('التقويم', 'Calendar') }, { id: 'daily', label: tr('الفحص اليومي', 'Daily inspection') }, { id: 'templates', label: tr('قوالب الفحص', 'Templates') }]} />
      <div className="mt-3">
        {tab === 'schedule' && <Card><DataTable columns={cols} rows={filtered} rowKey={(v) => v.e.id} exportName="inspection-schedule" title={tr('جدول الفحص', 'Inspection schedule')} onRowClick={(v) => nav(`/equipment/${v.e.id}`)} /></Card>}
        {tab === 'calendar' && (
          <Card>
            <CardHeader title={`${month}`} actions={<><Button size="icon" variant="outline" onClick={() => shift(-1)} aria-label="prev"><ChevronRight className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" /></Button><Button size="icon" variant="outline" onClick={() => shift(1)} aria-label="next"><ChevronLeft className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" /></Button></>} />
            <div className="flex flex-wrap gap-2 px-4 pt-2 text-[11px]"><Badge tone="blue">TUV</Badge><Badge tone="teal">{tr('فحص دوري', 'Periodic')}</Badge><Badge tone="orange">{tr('صيانة', 'Maintenance')}</Badge></div>
            <div className="grid grid-cols-7 gap-px overflow-x-auto p-3 text-xs">
              {wd.map((d) => <div key={d} className="py-1 text-center font-bold text-slate-500">{d}</div>)}
              {Array.from({ length: lead }).map((_, i) => <div key={`e${i}`} />)}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const day = String(i + 1).padStart(2, '0');
                const ev = events.get(`${month}-${day}`) ?? [];
                return (
                  <div key={day} className={`min-h-16 rounded border border-slate-100 p-1 ${`${month}-${day}` === now.toISOString().slice(0, 10) ? 'bg-teal/10' : 'bg-white'}`}>
                    <div className="num text-[10px] font-bold text-slate-400">{i + 1}</div>
                    {ev.slice(0, 3).map((e, j) => <Link key={j} to={`/equipment/${e.id}`} className={`num mb-0.5 block truncate rounded px-1 text-[10px] font-bold ${tone[e.kind]}`}>{e.np}</Link>)}
                    {ev.length > 3 && <div className="text-[10px] text-slate-500">+{ev.length - 3}</div>}
                  </div>
                );
              })}
            </div>
          </Card>
        )}
        {tab === 'daily' && <DailyForm />}
        {tab === 'templates' && <Templates />}
      </div>

      {addFor && <AddInspection equipmentId={addFor} onClose={() => setAddFor(null)} />}
      <span hidden>{lbl(INSP_KIND, 'daily')}{lbl(INSP_RESULT, 'pass')}{String(user?.id)}{toast.length}{save.length}</span>
    </div>
  );
}

function AddInspection({ equipmentId, onClose }: { equipmentId: string; onClose: () => void }) {
  const { tr, lang } = useLang();
  const { save, user } = useApp();
  const { toast } = useToast();
  const [f, setF] = useState({ kind: 'periodic', inspection_date: new Date().toISOString().slice(0, 10), next_due_date: '', result: 'pass', notes: '' });
  return (
    <Modal open onClose={onClose} title={tr('تسجيل فحص', 'Record inspection')} footer={<><Button variant="outline" onClick={onClose}>{tr('إلغاء', 'Cancel')}</Button><Button variant="brand" onClick={async () => {
      await save('inspections', { equipment_id: equipmentId, kind: f.kind as never, inspection_date: f.inspection_date, next_due_date: f.next_due_date || null, result: f.result as never, inspector: user?.name ?? null, notes: f.notes || null });
      toast(tr('تم الحفظ', 'Saved')); onClose();
    }}>{tr('حفظ', 'Save')}</Button></>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={tr('النوع', 'Kind')}><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{['periodic', 'safety', 'tuv'].map((k) => <option key={k} value={k}>{INSP_KIND[k][lang]}</option>)}</Select></Field>
        <Field label={tr('النتيجة', 'Result')}><Select value={f.result} onChange={(e) => setF({ ...f, result: e.target.value })}>{['pass', 'conditional', 'fail', 'pending'].map((k) => <option key={k} value={k}>{INSP_RESULT[k][lang]}</option>)}</Select></Field>
        <Field label={tr('تاريخ الفحص', 'Date')}><Input type="date" value={f.inspection_date} onChange={(e) => setF({ ...f, inspection_date: e.target.value })} /></Field>
        <Field label={tr('الفحص القادم', 'Next due')}><Input type="date" value={f.next_due_date} onChange={(e) => setF({ ...f, next_due_date: e.target.value })} /></Field>
        <Field label={tr('ملاحظات', 'Notes')} className="sm:col-span-2"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function checklistFor(typeName: string, templates: Array<{ equipment_type_name?: string | null; items: string[] }>): string[] {
  return templates.find((t) => t.equipment_type_name === typeName)?.items ?? DEFAULT_CHECKLISTS[typeName] ?? FALLBACK_CHECKLIST;
}

function DailyForm() {
  const { tr, lang } = useLang();
  const { db, save, user, can } = useApp();
  const { toast } = useToast();
  const [eqId, setEqId] = useState('');
  const [res, setRes] = useState<Record<string, 'ok' | 'defect' | 'na'>>({});
  const [notes, setNotes] = useState('');
  const [hold, setHold] = useState(false);
  const eq = db.equipment.find((e) => e.id === eqId);
  const items = eq ? checklistFor(eq.equipment_type, db.inspection_templates) : [];
  const defects = items.filter((i) => res[i] === 'defect');
  const critical = defects.filter((i) => CRITICAL_ITEMS.includes(i));
  const allAnswered = items.length > 0 && items.every((i) => res[i]);

  if (!can('manage_inspections') && !can('update_status')) return <Notice tone="yellow">{tr('لا تملك صلاحية تسجيل الفحص', 'No permission to record inspections')}</Notice>;
  return (
    <Card>
      <CardHeader title={tr('نموذج الفحص اليومي', 'Daily inspection form')} subtitle={tr('البنود تتبع نوع المعدة وقابلة للتخصيص من «قوالب الفحص».', 'Items follow the equipment type and can be customised in Templates.')} />
      <div className="space-y-3 p-4">
        <Field label={tr('المعدة', 'Equipment')}><Select value={eqId} onChange={(e) => { setEqId(e.target.value); setRes({}); }}><option value="">—</option>{db.equipment.map((e) => <option key={e.id} value={e.id}>{e.np_number} — {e.description}</option>)}</Select></Field>
        {eq && (
          <>
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {items.map((i) => (
                <div key={i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="text-sm font-bold">{CHECK_ITEM[i]?.[lang] ?? i}{CRITICAL_ITEMS.includes(i) && <Badge tone="orange" className="ms-2">{tr('سلامة', 'safety')}</Badge>}</span>
                  <div className="flex gap-1" role="radiogroup" aria-label={i}>
                    {(['ok', 'defect', 'na'] as const).map((v) => <button key={v} role="radio" aria-checked={res[i] === v} onClick={() => setRes({ ...res, [i]: v })} className={`rounded-lg px-3 py-1 text-xs font-bold ${res[i] === v ? (v === 'ok' ? 'bg-success text-white' : v === 'defect' ? 'bg-danger text-white' : 'bg-slate-500 text-white') : 'bg-slate-100 text-slate-600'}`}>{v === 'ok' ? tr('سليم', 'OK') : v === 'defect' ? tr('عيب', 'Defect') : 'N/A'}</button>)}
                  </div>
                </div>
              ))}
            </div>
            <Field label={tr('ملاحظات', 'Notes')}><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            {critical.length > 0 && <Notice tone="red" title={tr('عيوب تمس السلامة', 'Safety-related defects')}><label className="mt-1 flex items-center gap-2"><input type="checkbox" className="accent-danger" checked={hold} onChange={(e) => setHold(e.target.checked)} />{tr('فتح ملاحظة سلامة حرجة (Safety Hold) على المعدة', 'Open a critical safety issue (Safety Hold) on this equipment')}</label></Notice>}
            <Button variant="brand" disabled={!allAnswered} onClick={async () => {
              const result = defects.length === 0 ? 'pass' : critical.length ? 'fail' : 'conditional';
              await save('inspections', { equipment_id: eq.id, kind: 'daily', inspection_date: new Date().toISOString().slice(0, 10), result, inspector: user?.name ?? null, checklist: res, notes: notes || null, safety_critical: critical.length > 0 });
              if (hold && critical.length) await save('safety_issues', { equipment_id: eq.id, severity: 'critical', status: 'open', description: `${tr('فحص يومي', 'Daily inspection')}: ${critical.map((c) => CHECK_ITEM[c]?.[lang] ?? c).join('، ')}`, reported_at: new Date().toISOString() });
              await save('equipment', { id: eq.id, last_activity_at: new Date().toISOString() });
              toast(tr('تم حفظ الفحص اليومي', 'Daily inspection saved')); setRes({}); setNotes(''); setHold(false);
            }}>{tr('حفظ الفحص', 'Save inspection')}</Button>
            {!allAnswered && <span className="ms-2 text-xs text-slate-500">{tr('أجب عن كل البنود', 'Answer every item')}</span>}
          </>
        )}
        {!eq && <Empty title={tr('اختر معدة لعرض بنود الفحص', 'Select equipment to show its checklist')} />}
      </div>
    </Card>
  );
}

function Templates() {
  const { tr, lang } = useLang();
  const { db, save, can } = useApp();
  const { toast } = useToast();
  const types = db.equipment_types;
  if (types.length === 0) return <Empty title={tr('لا توجد أنواع معدات', 'No equipment types')} />;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {types.map((t) => {
        const tpl = db.inspection_templates.find((x) => x.equipment_type_name === t.name_en);
        const items = tpl?.items ?? DEFAULT_CHECKLISTS[t.name_en] ?? FALLBACK_CHECKLIST;
        const toggle = async (k: string) => {
          const next = items.includes(k) ? items.filter((x) => x !== k) : [...items, k];
          await save('inspection_templates', { id: tpl?.id, equipment_type_id: t.id, equipment_type_name: t.name_en, name: `Daily inspection — ${t.name_en}`, items: DAILY_CHECK_ITEMS.filter((i) => next.includes(i)) });
          toast(tr('تم تحديث القالب', 'Template updated'));
        };
        return (
          <Card key={t.id}>
            <CardHeader title={`${t.name_ar} / ${t.name_en}`} subtitle={tpl ? undefined : tr('القالب الافتراضي', 'Default template')} />
            <div className="grid grid-cols-2 gap-1 p-3">
              {DAILY_CHECK_ITEMS.map((k) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-teal" disabled={!can('manage_inspections')} checked={items.includes(k)} onChange={() => void toggle(k)} />{CHECK_ITEM[k][lang]}</label>)}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

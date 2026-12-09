import { Plus } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DataTable, type Col } from '../components/shared/DataTable';
import { FilterBar } from '../components/shared/FilterBar';
import { AvailabilityBadge, Countdown, FreshnessBadge, OpBadge, ReadinessBadge, TuvStatusBadge, VerificationBadge } from '../components/shared/badges';
import { Button, Card, Notice, PageTitle } from '../components/ui/ui';
import { useLang } from '../i18n';
import { requiredActionKey } from '../lib/tuv';
import { activeFilterCount } from '../lib/filters';
import type { EquipmentView } from '../lib/readiness';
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

export default function EquipmentListPage({ preset }: { preset: Preset }) {
  const { tr, lang, date, ago } = useLang();
  const { views, can } = useApp();
  const { filtered, filter } = useFilters();
  const nav = useNavigate();

  const rows = useMemo(() => {
    const p: Record<Preset, (v: EquipmentView) => boolean> = {
      all: () => true,
      ready: (v) => v.availability === 'ready',
      stopped: (v) => v.availability === 'out_of_service' || v.availability === 'blocked',
      'needs-inspection': (v) => v.needsInspection,
      expired: (v) => v.tuv.status === 'expired',
    };
    return filtered.filter(p[preset]);
  }, [filtered, preset]);

  const titles: Record<Preset, [string, string, string]> = {
    all: ['جميع المعدات — سجل المعدات الرئيسي', 'All Equipment — Equipment Master Register', 'كل معدة بسجل واحد: الهوية والتشغيل والفحص والموقع.'],
    ready: ['المعدات الجاهزة للعمل', 'Ready Equipment', 'حالتها «متاحة/احتياط» ولا توجد موانع (سلامة، صيانة، TUV منتهٍ أو ناقص). المعدة لا تظهر هنا لمجرد أن تاريخ TUV لم ينتهِ.'],
    stopped: ['المعدات المتوقفة / غير الجاهزة', 'Stopped / Not-ready Equipment', 'خارج الخدمة أو محجوبة بسبب مانع (Safety Hold، شهادة منتهية أو ناقصة، فحص غير ناجح).'],
    'needs-inspection': ['المعدات التي تحتاج فحصاً', 'Equipment Needing Inspection', 'فحص دوري متأخر/قريب، شهادة TUV منتهية أو تنتهي خلال 30 يوماً أو بلا سجل، أو حالتها «تحت الفحص / بانتظار TUV».'],
    expired: ['المعدات ذات الشهادات المنتهية', 'Equipment with Expired Certificates', 'تاريخ انتهاء TUV المسجل سبق اليوم. تنبيه منع التشغيل قائم إلى أن تتم المراجعة وفق سياسة الشركة.'],
  };
  const [ta, te, sub] = titles[preset];

  const cols: Col<EquipmentView>[] = [
    { key: 'np', header: 'NP#', value: (v) => v.e.np_number, render: (v) => <Link to={`/equipment/${v.e.id}`} className="num font-extrabold text-brand underline-offset-2 hover:underline" onClick={(e) => e.stopPropagation()}>{v.e.np_number}</Link> },
    { key: 'desc', header: tr('الوصف', 'Description'), value: (v) => v.e.description, render: (v) => <div><div className="font-bold">{v.e.description}</div><div className="text-[11px] text-slate-500">{v.e.equipment_type}</div></div> },
    { key: 'mfr', header: tr('الشركة / الموديل', 'Make / Model'), value: (v) => [v.e.manufacturer, v.e.model].filter(Boolean).join(' '), hideOnMobile: true },
    { key: 'project', header: tr('المشروع', 'Project'), value: (v) => v.project?.name ?? '', hideOnMobile: true },
    { key: 'driver', header: tr('السائق', 'Driver'), value: (v) => v.driver?.full_name ?? '', render: (v) => v.driver?.full_name ?? <span className="text-slate-400">{tr('غير مسندة', 'Unassigned')}</span>, hideOnMobile: true },
    { key: 'op', header: tr('الحالة التشغيلية', 'Operational status'), value: (v) => v.e.operational_status, render: (v) => <OpBadge status={v.e.operational_status} /> },
    { key: 'avail', header: tr('الجاهزية الفعلية', 'Availability'), value: (v) => v.availability, render: (v) => <AvailabilityBadge a={v.availability} /> },
    { key: 'ready', header: tr('الموانع', 'Blockers'), value: (v) => v.readiness.level, render: (v) => <ReadinessBadge v={v} />, hideOnMobile: true },
    { key: 'tuv', header: tr('حالة TUV', 'TUV status'), value: (v) => v.tuv.status, render: (v) => <TuvStatusBadge info={v.tuv} /> },
    { key: 'exp', header: tr('انتهاء TUV', 'TUV expiry'), value: (v) => v.tuv.expiry, render: (v) => <span className="num">{v.tuv.expiry ? date(v.tuv.expiry) : '—'}</span> },
    { key: 'days', header: tr('الأيام المتبقية', 'Days left'), value: (v) => v.tuv.days, render: (v) => <Countdown info={v.tuv} /> },
    { key: 'ver', header: tr('التحقق من الشهادة', 'Verification'), value: (v) => v.tuv.verification, render: (v) => <VerificationBadge v={v.tuv.verification} />, hideOnMobile: true },
    { key: 'loc', header: tr('الموقع', 'Location'), value: (v) => v.location.freshness, render: (v) => <FreshnessBadge f={v.location.freshness} />, hideOnMobile: true },
    { key: 'act', header: tr('آخر نشاط', 'Last activity'), value: (v) => v.e.last_activity_at ?? '', render: (v) => <span className="text-xs">{v.e.last_activity_at ? ago(v.e.last_activity_at) : tr('لا يوجد', 'None')}</span>, hideOnMobile: true },
  ];
  if (preset === 'expired' || preset === 'needs-inspection') {
    cols.push({ key: 'action', header: tr('الإجراء المطلوب', 'Required action'), value: (v) => ACTION_TEXT[requiredActionKey(v.tuv)]?.[lang] ?? '' });
  }

  return (
    <div>
      <PageTitle
        title={lang === 'ar' ? ta : te}
        subtitle={sub}
        actions={can('edit_equipment') && <Button variant="brand" onClick={() => nav('/equipment/new')}><Plus className="h-4 w-4" />{tr('إضافة معدة', 'Add equipment')}</Button>}
      />
      {preset === 'ready' && <Notice tone="yellow" className="mb-3" title={tr('قرار الجاهزية', 'Readiness decision')}>{tr('الجاهزية تخضع لسياسات السلامة والتشغيل المعتمدة لدى الشركة، لا لتاريخ TUV وحده.', 'Readiness follows the company safety and operating policies — not the TUV date alone.')}</Notice>}
      <FilterBar compact />
      <Card>
        <DataTable
          columns={cols}
          rows={rows}
          rowKey={(v) => v.e.id}
          onRowClick={(v) => nav(`/equipment/${v.e.id}`)}
          exportName={`equipment-${preset}`}
          title={lang === 'ar' ? ta : te}
          filtersNote={activeFilterCount(filter) ? tr(`مع فلاتر نشطة (${activeFilterCount(filter)})`, `${activeFilterCount(filter)} active filters`) : undefined}
          rowClass={(v) => (v.tuv.status === 'expired' ? 'bg-red-50/50' : undefined)}
        />
      </Card>
      {views.length === 0 && null}
    </div>
  );
}

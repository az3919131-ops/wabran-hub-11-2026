import { Upload, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DataTable, type Col } from '../components/shared/DataTable';
import { FilterBar } from '../components/shared/FilterBar';
import { CertificateDialog, VerifyDialog } from '../components/shared/dialogs';
import { Countdown, InspBadge, TuvStatusBadge, VerificationBadge, bandColor } from '../components/shared/badges';
import { KpiCard } from '../components/shared/Kpi';
import { Button, Card, CardHeader, Notice, PageTitle } from '../components/ui/ui';
import { useLang } from '../i18n';
import { applyFilter, EMPTY_FILTER, type TuvFilter } from '../lib/filters';
import type { EquipmentView } from '../lib/readiness';
import { requiredActionKey } from '../lib/tuv';
import { useApp } from '../store/AppProvider';
import { useFilters } from '../store/FilterContext';
import { ACTION_TEXT } from './EquipmentListPage';

const CLASSES: Array<{ id: TuvFilter; ar: string; en: string; tone: 'green' | 'orange' | 'darkred' | 'gray' | 'blue' | 'red' }> = [
  { id: 'on_track', ar: 'سارية حسب التاريخ المسجل', en: 'Valid by Recorded Date', tone: 'green' },
  { id: 'expiring_soon', ar: 'تنتهي قريباً', en: 'Expiring Soon', tone: 'orange' },
  { id: 'expired', ar: 'منتهية', en: 'Expired', tone: 'darkred' },
  { id: 'no_record', ar: 'لا يوجد سجل', en: 'No Record', tone: 'gray' },
  { id: 'verification_required', ar: 'يتطلب التحقق', en: 'Verification Required', tone: 'blue' },
  { id: 'verification_failed', ar: 'فشل التحقق', en: 'Verification Failed', tone: 'red' },
];

export default function TuvPage() {
  const { tr, lang, date } = useLang();
  const { views, can, settings } = useApp();
  const { filtered } = useFilters();
  const [cls, setCls] = useState<TuvFilter | null>(null);
  const [certFor, setCertFor] = useState<string | null>(null);
  const [verifyFor, setVerifyFor] = useState<string | null>(null);

  const rows = useMemo(() => (cls ? applyFilter(filtered, { ...EMPTY_FILTER, tuv: [cls] }) : filtered), [filtered, cls]);
  const count = (c: TuvFilter) => applyFilter(filtered, { ...EMPTY_FILTER, tuv: [c] }).length;
  const b = settings.tuv_bands;

  const cols: Col<EquipmentView>[] = [
    { key: 'np', header: 'NP#', value: (v) => v.e.np_number, render: (v) => <Link to={`/equipment/${v.e.id}`} className="num font-extrabold text-brand">{v.e.np_number}</Link> },
    { key: 'desc', header: tr('وصف المعدة', 'Equipment description'), value: (v) => v.e.description },
    { key: 'cert', header: tr('رقم الشهادة', 'Certificate no.'), value: (v) => v.tuv.cert?.certificate_number, render: (v) => v.tuv.cert?.certificate_number ?? <span className="text-slate-400">{tr('غير متوفر', 'n/a')}</span>, hideOnMobile: true },
    { key: 'agency', header: tr('جهة الفحص', 'Inspection company'), value: (v) => v.tuv.cert?.inspection_agency, hideOnMobile: true },
    { key: 'cdate', header: tr('تاريخ الشهادة', 'Certificate date'), value: (v) => v.tuv.cert?.inspection_date, render: (v) => (v.tuv.cert?.inspection_date ? date(v.tuv.cert.inspection_date) : '—'), hideOnMobile: true },
    { key: 'exp', header: tr('تاريخ الانتهاء', 'Expiry date'), value: (v) => v.tuv.expiry, render: (v) => <span className="num">{v.tuv.expiry ? date(v.tuv.expiry) : '—'}</span> },
    { key: 'days', header: tr('الأيام المتبقية', 'Days remaining'), value: (v) => v.tuv.days, render: (v) => <Countdown info={v.tuv} /> },
    { key: 'st', header: tr('حالة TUV', 'TUV status'), value: (v) => v.tuv.status, render: (v) => <TuvStatusBadge info={v.tuv} /> },
    { key: 'ver', header: tr('التحقق من الشهادة', 'Certificate verification'), value: (v) => v.tuv.verification, render: (v) => <VerificationBadge v={v.tuv.verification} /> },
    { key: 'insp', header: tr('حالة الفحص', 'Inspection status'), value: (v) => v.inspection.status, render: (v) => <InspBadge s={v.inspection.status} />, hideOnMobile: true },
    { key: 'orig', header: tr('النص الأصلي', 'Original text'), value: (v) => v.tuv.cert?.original_expiry_text, render: (v) => <span className="ltr text-xs text-slate-500">{v.tuv.cert?.original_expiry_text ?? '—'}</span>, hideOnMobile: true },
    { key: 'action', header: tr('الإجراء المطلوب', 'Required action'), value: (v) => ACTION_TEXT[requiredActionKey(v.tuv)]?.[lang] },
    { key: 'btn', header: '', sortable: false, noExport: true, value: () => '', render: (v) => (
      <div className="flex gap-1 whitespace-nowrap">
        {can('upload_documents') && <Button size="sm" variant="outline" onClick={() => setCertFor(v.e.id)}><Upload className="h-3.5 w-3.5" />{tr('شهادة', 'Cert')}</Button>}
        {v.tuv.cert && can('verify_certificates') && <Button size="sm" variant="ghost" onClick={() => setVerifyFor(v.tuv.cert!.id)}><ShieldCheck className="h-3.5 w-3.5" />{tr('تحقق', 'Verify')}</Button>}
      </div>) },
  ];

  return (
    <div>
      <PageTitle title="TUV & INSPECTION CONTROL CENTER" subtitle={tr('حالة انتهاء الشهادة (من التاريخ المسجل) منفصلة عن التحقق من الشهادة', 'Certificate expiry status (from the recorded date) is separate from certificate verification')} />
      <Notice tone="yellow" className="mb-3" title="Not Independently Verified">{tr('لا يوجد ربط مباشر مع TÜV AUSTRIA (لا API أو وسيلة تحقق رسمية متاحة ومصرح بها). تاريخ الانتهاء في Excel ليس إثباتاً لأصالة الشهادة؛ تبقى كل شهادة «لم يتم التحقق مستقلاً» حتى يسجل مراجع معتمد نتيجة التحقق مع مرجعها.', 'There is no direct TÜV AUSTRIA integration (no official authorised API or verification channel). An expiry date in Excel is not proof of authenticity; every certificate stays "Not independently verified" until an authorised reviewer records the result with a reference.')}</Notice>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {CLASSES.map((c) => <KpiCard key={c.id} label={lang === 'ar' ? c.ar : c.en} value={count(c.id)} tone={c.tone} active={cls === c.id} onClick={() => setCls(cls === c.id ? null : c.id)} />)}
      </div>

      <Card className="mb-4">
        <CardHeader title={tr('نظام العداد — ألوان الأيام المتبقية (قابلة للتعديل من الإعدادات)', 'Countdown system — days-remaining colours (editable in Settings)')} />
        <div className="flex flex-wrap gap-3 p-3 text-xs font-bold">
          {[
            ['green', `> ${b.greenAbove}`, tr('أخضر', 'Green')],
            ['yellow', `${b.yellowAbove + 1} – ${b.greenAbove}`, tr('أصفر', 'Yellow')],
            ['orange', `${b.orangeAbove + 1} – ${b.yellowAbove}`, tr('برتقالي', 'Orange')],
            ['red', `0 – ${b.orangeAbove}`, tr('أحمر', 'Red')],
            ['darkred', tr('منتهية', 'expired'), tr('أحمر داكن', 'Dark red')],
            ['gray', tr('بلا تاريخ', 'no date'), tr('رمادي', 'Grey')],
          ].map(([band, range, name]) => <span key={band} className="inline-flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-full" style={{ background: bandColor[band as keyof typeof bandColor] }} />{name}: <span className="num font-normal">{range}</span></span>)}
        </div>
      </Card>

      <FilterBar compact show={['equipment', 'inspection', 'operational']} />
      <Card>
        <DataTable columns={cols} rows={rows} rowKey={(v) => v.e.id} exportName="tuv-certificates" title={tr('شهادات TUV — لوحة الفحص', 'TUV certificates — inspection dashboard')} pageSize={30} rowClass={(v) => (v.tuv.status === 'expired' ? 'bg-red-50/60' : undefined)} />
      </Card>
      {views.length === 0 && null}
      {certFor && <CertificateDialog equipmentId={certFor} open onClose={() => setCertFor(null)} />}
      {verifyFor && <VerifyDialog certId={verifyFor} open onClose={() => setVerifyFor(null)} />}
    </div>
  );
}

import type { Db } from '../data/types';
import { AVAILABILITY, DATA_QUALITY, DOC_TYPE, DUTY, FRESHNESS, INSP_RESULT, INSP_STATUS, LOC_SOURCE, MAINT_STATUS, MAINT_TYPE, OP_STATUS, TUV_STATUS, VERIFICATION, pick, READINESS_FLAG, type Lang } from '../i18n/labels';
import { diffDays, todayInRiyadh } from './dates';
import { computeKpis, type EquipmentView } from './readiness';
import type { FleetSettings } from './settings';

export type Cell = string | number | null;
export interface ReportResult {
  columns: string[];
  rows: Cell[][];
}
export interface ReportCtx {
  views: EquipmentView[]; // already filtered when "apply filters" is on
  db: Db;
  settings: FleetSettings;
  now: Date;
  lang: Lang;
}
export interface ReportDef {
  id: string;
  ar: string;
  en: string;
  run: (c: ReportCtx) => ReportResult;
}

const L = (c: ReportCtx) => (ar: string, en: string) => (c.lang === 'ar' ? ar : en);
const lab = (c: ReportCtx, m: Record<string, { ar: string; en: string }>, k: string | null | undefined) => pick(m, k, c.lang);
const drvName = (c: ReportCtx, id?: string | null) => (id ? (c.db.drivers.find((d) => d.id === id)?.full_name ?? '') : '');
const prjName = (c: ReportCtx, id?: string | null) => (id ? (c.db.projects.find((d) => d.id === id)?.name ?? '') : '');
const siteName = (c: ReportCtx, id?: string | null) => (id ? (c.db.sites.find((d) => d.id === id)?.name ?? '') : '');
const eqNp = (c: ReportCtx, id?: string | null) => c.db.equipment.find((e) => e.id === id)?.np_number ?? '';
const inFiltered = (c: ReportCtx) => new Set(c.views.map((v) => v.e.id));

export const REPORTS: ReportDef[] = [
  {
    id: 'equipment_master', ar: 'سجل المعدات الرئيسي', en: 'Equipment Master Report',
    run: (c) => { const t = L(c); return { columns: ['NP#', 'SL#', t('الوصف', 'Description'), t('النوع', 'Type'), t('الشركة', 'Manufacturer'), t('الموديل', 'Model'), t('اللوحة', 'Plate'), t('المشروع', 'Project'), t('السائق', 'Driver'), t('الحالة التشغيلية', 'Operational status'), t('الجاهزية الفعلية', 'Availability'), t('انتهاء TUV', 'TUV expiry'), t('الأيام', 'Days'), t('التحقق', 'Verification'), t('المصدر', 'Source')], rows: c.views.map((v) => [v.e.np_number, v.e.sl_number ?? null, v.e.description, v.e.equipment_type, v.e.manufacturer ?? null, v.e.model ?? null, v.e.plate_number ?? null, v.project?.name ?? null, v.driver?.full_name ?? null, lab(c, OP_STATUS, v.e.operational_status), lab(c, AVAILABILITY, v.availability), v.tuv.expiry, v.tuv.days, lab(c, VERIFICATION, v.tuv.verification), v.e.source_file ? `${v.e.source_file}#${v.e.source_row ?? ''}` : null]) }; },
  },
  {
    id: 'tuv_expiry', ar: 'تقرير انتهاء شهادات TUV', en: 'TUV Expiry Report',
    run: (c) => { const t = L(c); return { columns: ['NP#', t('الوصف', 'Description'), t('النص الأصلي', 'Original text'), t('تاريخ الانتهاء', 'Expiry'), t('الأيام المتبقية', 'Days left'), t('الحالة', 'Status'), t('التحقق من الشهادة', 'Verification'), t('جودة البيانات', 'Data quality'), t('صف المصدر', 'Source row')], rows: [...c.views].sort((a, b) => (a.tuv.days ?? 1e9) - (b.tuv.days ?? 1e9)).map((v) => [v.e.np_number, v.e.description, v.tuv.cert?.original_expiry_text ?? null, v.tuv.expiry, v.tuv.days, lab(c, TUV_STATUS, v.tuv.status), lab(c, VERIFICATION, v.tuv.verification), lab(c, DATA_QUALITY, v.tuv.dataQuality), v.tuv.cert?.source_row ?? null]) }; },
  },
  {
    id: 'tuv_expired', ar: 'المعدات ذات الشهادات المنتهية', en: 'Expired Equipment Certificates',
    run: (c) => { const t = L(c); return { columns: ['NP#', t('الوصف', 'Description'), t('تاريخ الانتهاء', 'Expiry'), t('منتهية منذ (يوم)', 'Expired (days)'), t('الحالة التشغيلية', 'Operational status'), t('الإجراء', 'Action')], rows: c.views.filter((v) => v.tuv.status === 'expired').map((v) => [v.e.np_number, v.e.description, v.tuv.expiry, Math.abs(v.tuv.days ?? 0), lab(c, OP_STATUS, v.e.operational_status), t('لا تشغيل حتى المراجعة وفق سياسة الشركة', 'No operation until reviewed under company policy')]) }; },
  },
  {
    id: 'no_tuv', ar: 'المعدات دون سجل TUV', en: 'Equipment Without TUV Records',
    run: (c) => { const t = L(c); return { columns: ['NP#', t('الوصف', 'Description'), t('النص الأصلي', 'Original text'), t('جودة البيانات', 'Data quality'), t('ملف مرفق', 'File attached')], rows: c.views.filter((v) => v.tuv.status === 'no_record').map((v) => [v.e.np_number, v.e.description, v.tuv.cert?.original_expiry_text ?? null, lab(c, DATA_QUALITY, v.tuv.dataQuality), v.tuv.hasAttachment ? t('نعم', 'Yes') : t('لا', 'No')]) }; },
  },
  {
    id: 'upcoming_inspection', ar: 'تقرير الفحوصات القادمة', en: 'Upcoming Inspection Report',
    run: (c) => { const t = L(c); const today = todayInRiyadh(c.now); const rows: Cell[][] = []; for (const v of c.views) { if (v.tuv.expiry && v.tuv.days !== null && v.tuv.days <= 120) rows.push([v.e.np_number, v.e.description, 'TUV', v.tuv.expiry, v.tuv.days]); if (v.inspection.next && diffDays(today, v.inspection.next) <= 120) rows.push([v.e.np_number, v.e.description, t('فحص دوري', 'Periodic'), v.inspection.next, diffDays(today, v.inspection.next)]); } return { columns: ['NP#', t('الوصف', 'Description'), t('النوع', 'Kind'), t('التاريخ', 'Due date'), t('الأيام', 'Days')], rows: rows.sort((a, b) => Number(a[4]) - Number(b[4])) }; },
  },
  {
    id: 'maintenance', ar: 'تقرير الصيانة', en: 'Maintenance Report',
    run: (c) => { const t = L(c); const ids = inFiltered(c); return { columns: ['NP#', t('النوع', 'Type'), t('الحالة', 'Status'), t('آخر', 'Last'), t('قادم', 'Next'), t('ملاحظات', 'Notes')], rows: c.db.maintenance_records.filter((m) => ids.has(m.equipment_id)).map((m) => [eqNp(c, m.equipment_id), lab(c, MAINT_TYPE, m.maintenance_type), lab(c, MAINT_STATUS, m.status), m.last_date ?? null, m.next_date ?? null, m.notes ?? null]) }; },
  },
  {
    id: 'availability', ar: 'تقرير جاهزية المعدات', en: 'Equipment Availability Report',
    run: (c) => { const t = L(c); return { columns: ['NP#', t('الوصف', 'Description'), t('الحالة التشغيلية', 'Operational'), t('الجاهزية الفعلية', 'Effective availability'), t('الموانع', 'Blockers')], rows: c.views.map((v) => [v.e.np_number, v.e.description, lab(c, OP_STATUS, v.e.operational_status), lab(c, AVAILABILITY, v.availability), v.readiness.flags.filter((f) => f.severity !== 'info').map((f) => pick(READINESS_FLAG, f.code, c.lang)).join(' | ') || null]) }; },
  },
  {
    id: 'daily_status', ar: 'تقرير الحالة اليومية للأسطول', en: 'Daily Fleet Status Report',
    run: (c) => { const t = L(c); const today = todayInRiyadh(c.now); const d = new Map(c.db.daily_equipment_status.filter((x) => x.status_date === today).map((x) => [x.equipment_id, x])); return { columns: ['NP#', t('الوصف', 'Description'), t('السائق', 'Driver'), t('حُدِّثت اليوم', 'Updated today'), t('الحالة', 'Status'), t('ساعات العمل', 'Working hrs'), t('سبب التوقف', 'Stop reason'), t('ملاحظات', 'Remarks')], rows: c.views.map((v) => { const r = d.get(v.e.id); return [v.e.np_number, v.e.description, v.driver?.full_name ?? null, r ? t('نعم', 'Yes') : t('لا — غير مؤكدة', 'No — unconfirmed'), r ? lab(c, OP_STATUS, r.current_status) : null, r?.working_hours ?? null, r?.stop_reason ?? null, r?.remarks ?? null]; }) }; },
  },
  {
    id: 'driver_assignment', ar: 'تقرير إسناد السائقين', en: 'Driver Assignment Report',
    run: (c) => { const t = L(c); return { columns: [t('السائق', 'Driver'), t('الرقم الوظيفي', 'Employee no.'), t('المعدات', 'Equipment'), t('المشروع', 'Project'), t('الحالة', 'Duty'), t('آخر تسجيل', 'Last check-in')], rows: c.db.drivers.map((d) => [d.full_name, d.employee_number ?? null, c.views.filter((v) => v.e.assigned_driver_id === d.id).map((v) => v.e.np_number).join(', ') || null, prjName(c, d.project_id) || null, lab(c, DUTY, d.duty_status), d.last_checkin_at ?? null]) }; },
  },
  {
    id: 'by_project', ar: 'المعدات حسب المشروع', en: 'Equipment by Project',
    run: (c) => { const t = L(c); const m = new Map<string, EquipmentView[]>(); for (const v of c.views) m.set(v.e.project_id ?? '', [...(m.get(v.e.project_id ?? '') ?? []), v]); return { columns: [t('المشروع', 'Project'), t('العدد', 'Count'), t('جاهزة', 'Ready'), t('تعمل', 'Working'), t('غير جاهزة', 'Not ready'), t('صيانة', 'Maintenance'), 'TUV ' + t('منتهية', 'expired')], rows: [...m.entries()].map(([k, a]) => [prjName(c, k) || t('بدون مشروع', 'No project'), a.length, a.filter((v) => v.availability === 'ready').length, a.filter((v) => v.availability === 'working').length, a.filter((v) => v.availability === 'blocked' || v.availability === 'out_of_service').length, a.filter((v) => v.availability === 'maintenance').length, a.filter((v) => v.tuv.status === 'expired').length]) }; },
  },
  {
    id: 'by_site', ar: 'المعدات حسب الموقع', en: 'Equipment by Site',
    run: (c) => { const t = L(c); const m = new Map<string, EquipmentView[]>(); for (const v of c.views) m.set(v.e.site_id ?? '', [...(m.get(v.e.site_id ?? '') ?? []), v]); return { columns: [t('الموقع', 'Site'), t('العدد', 'Count'), t('أرقام NP', 'NP numbers')], rows: [...m.entries()].map(([k, a]) => [siteName(c, k) || t('بدون موقع محدد', 'No site'), a.length, a.map((v) => v.e.np_number).join(', ')]) }; },
  },
  {
    id: 'last_locations', ar: 'آخر المواقع المُبلَّغ عنها', en: 'Last Reported Locations',
    run: (c) => { const t = L(c); return { columns: ['NP#', t('النوع', 'Type'), t('السائق', 'Driver'), t('الحداثة', 'Freshness'), t('وقت الموقع', 'Timestamp'), t('المصدر', 'Source'), t('خط العرض', 'Lat'), t('خط الطول', 'Lng')], rows: c.views.map((v) => { const l = v.location.loc; return [v.e.np_number, v.e.equipment_type, v.driver?.full_name ?? null, lab(c, FRESHNESS, v.location.freshness), l?.reported_at ?? null, l ? lab(c, LOC_SOURCE, l.source) : null, l?.latitude ?? null, l?.longitude ?? null]; }) }; },
  },
  {
    id: 'location_compliance', ar: 'الالتزام بتحديث المواقع', en: 'Location Update Compliance',
    run: (c) => { const t = L(c); return { columns: [t('السائق', 'Driver'), t('المعدة', 'Equipment'), t('موافقة الموقع', 'Consent'), t('آخر موقع', 'Last location'), t('الحداثة', 'Freshness'), t('ملاحظة', 'Note')], rows: c.db.drivers.filter((d) => d.active).map((d) => { const eq = c.views.filter((v) => v.e.assigned_driver_id === d.id); const p = c.db.location_permissions.filter((x) => x.driver_id === d.id).sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0]; const consent = !p ? t('لا يوجد سجل', 'No record') : p.granted && !p.revoked_at ? t('ممنوحة', 'Granted') : t('مسحوبة/غير ممنوحة', 'Withdrawn/not granted'); const f = eq[0]?.location.freshness; return [d.full_name, eq.map((v) => v.e.np_number).join(', ') || null, consent, eq[0]?.location.loc?.reported_at ?? null, f ? lab(c, FRESHNESS, f) : null, t('عدم المشاركة لا يُعد مخالفة تلقائية — يخضع لسياسة الشركة', 'Not sharing is not an automatic violation — per company policy')]; }) }; },
  },
  {
    id: 'whatsapp_response', ar: 'تقرير ردود WhatsApp', en: 'WhatsApp Response Report',
    run: (c) => { const t = L(c); return { columns: [t('السائق', 'Driver'), 'NP#', t('النوع', 'Type'), t('وقت الإرسال', 'Sent'), t('التسليم', 'Delivery'), t('الرد', 'Response'), t('وقت الرد', 'Response time'), t('الإجراء', 'Linked action')], rows: c.db.whatsapp_messages.filter((m) => m.direction === 'outbound').map((m) => [drvName(c, m.driver_id) || null, eqNp(c, m.equipment_id) || null, m.purpose ?? m.message_type, m.sent_at, m.delivery_status, m.response ?? null, m.response_at ?? null, m.linked_action ?? null]) }; },
  },
  {
    id: 'inspection_history', ar: 'سجل الفحوصات', en: 'Inspection History',
    run: (c) => { const t = L(c); const ids = inFiltered(c); return { columns: ['NP#', t('النوع', 'Kind'), t('التاريخ', 'Date'), t('النتيجة', 'Result'), t('القادم', 'Next due'), t('المفتش', 'Inspector'), t('ملاحظات', 'Notes')], rows: c.db.inspections.filter((i) => ids.has(i.equipment_id)).sort((a, b) => b.inspection_date.localeCompare(a.inspection_date)).map((i) => [eqNp(c, i.equipment_id), i.kind, i.inspection_date, pick(INSP_RESULT, i.result, c.lang), i.next_due_date ?? null, i.inspector ?? null, i.notes ?? null]) }; },
  },
  {
    id: 'document_expiry', ar: 'تقرير انتهاء المستندات والرخص', en: 'Document Expiry Report',
    run: (c) => { const t = L(c); const today = todayInRiyadh(c.now); const rows: Cell[][] = []; for (const d of c.db.equipment_documents) if (d.expiry_date) rows.push([eqNp(c, d.equipment_id) || null, pick(DOC_TYPE, d.doc_type, c.lang), d.file_name, d.expiry_date, diffDays(today, d.expiry_date)]); for (const d of [...c.db.drivers, ...c.db.operators]) if (d.license_expiry) rows.push([d.full_name, t('رخصة قيادة/تشغيل', 'Driving/operating licence'), d.license_type ?? null, d.license_expiry, diffDays(today, d.license_expiry)]); return { columns: [t('المعدة / الشخص', 'Equipment / person'), t('النوع', 'Type'), t('الملف', 'File'), t('تاريخ الانتهاء', 'Expiry'), t('الأيام', 'Days')], rows: rows.sort((a, b) => Number(a[4]) - Number(b[4])) }; },
  },
  {
    id: 'monthly_performance', ar: 'الأداء الشهري للأسطول', en: 'Monthly Fleet Performance',
    run: (c) => { const t = L(c); const months: string[] = []; const base = new Date(c.now); for (let i = 5; i >= 0; i--) { const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - i, 1)); months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`); } const cnt = (xs: string[], m: string) => xs.filter((x) => x.startsWith(m)).length; return { columns: [t('الشهر', 'Month'), t('تحديثات يومية', 'Daily updates'), t('تغييرات حالة', 'Status changes'), t('فحوصات', 'Inspections'), t('صيانة مكتملة', 'Maintenance completed'), t('مواقع مُبلَّغة', 'Locations reported'), t('رسائل WhatsApp', 'WhatsApp messages')], rows: months.map((m) => [m, cnt(c.db.daily_equipment_status.map((d) => d.status_date), m), cnt(c.db.equipment_status_history.map((h) => todayInRiyadh(new Date(h.changed_at))), m), cnt(c.db.inspections.map((i) => i.inspection_date), m), cnt(c.db.maintenance_records.filter((r) => r.status === 'completed').map((r) => r.last_date ?? ''), m), cnt(c.db.equipment_locations.map((l) => todayInRiyadh(new Date(l.reported_at))), m), cnt(c.db.whatsapp_messages.map((w) => todayInRiyadh(new Date(w.sent_at))), m)]) }; },
  },
  {
    id: 'executive_summary', ar: 'الملخص التنفيذي للأسطول', en: 'Executive Fleet Summary',
    run: (c) => { const t = L(c); const k = computeKpis(c.views); return { columns: [t('المؤشر', 'Indicator'), t('القيمة', 'Value')], rows: [[t('إجمالي المعدات', 'Total equipment'), k.total], [t('الجاهزة للعمل', 'Ready'), k.ready], [t('قيد العمل', 'Working'), k.working], [t('المتوقفة / غير الجاهزة', 'Stopped / not ready'), k.stopped], [t('تحت الصيانة', 'Under maintenance'), k.maintenance], [t('تحت الفحص', 'Under inspection'), k.inspection], [t('TUV سارية (حسب التاريخ)', 'TUV valid (by date)'), k.tuvValid], [t('TUV منتهية', 'TUV expired'), k.tuvExpired], [t('تنتهي ≤ 30 يوماً', 'Expiring ≤ 30 d'), k.exp30], [t('تنتهي ≤ 60 يوماً', 'Expiring ≤ 60 d'), k.exp60], [t('تنتهي ≤ 90 يوماً', 'Expiring ≤ 90 d'), k.exp90], [t('دون سجل TUV', 'No TUV record'), k.noRecord], [t('شهادات لم يُتحقق منها', 'Certificates not verified'), k.notVerified], [t('مواقع حديثة', 'Recent locations'), k.recentLocation], [t('مواقع قديمة', 'Stale locations'), k.staleLocation], [t('بلا موقع', 'Unknown location'), k.unknownLocation], [t('تحتاج إجراءً عاجلاً', 'Need urgent action'), k.urgent], [t('لم تُحدَّث اليوم', 'Not updated today'), k.notUpdatedToday]] }; },
  },
];

void INSP_STATUS;

import { ArrowRight, ExternalLink, FileText, MapPin, Pencil, Plus, ShieldCheck, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import MapView from '../components/shared/MapView';
import { CertificateDialog, DocumentDialog, LocationDialog, MaintenanceDialog, StatusChanger, VerifyDialog, WhatsAppSend } from '../components/shared/dialogs';
import { ApprovalBadge, AvailabilityBadge, Countdown, FreshnessBadge, InspBadge, MaintBadge, OpBadge, ReadinessAlerts, SourceText, TuvStatusBadge, VerificationBadge } from '../components/shared/badges';
import { Badge, Button, Card, CardHeader, Empty, Field, Input, Notice, Select, Tabs, Textarea, useToast } from '../components/ui/ui';
import { useLang } from '../i18n';
import { DATA_QUALITY, DOC_TYPE, INSP_KIND, INSP_RESULT, MAINT_TYPE, OP_STATUS, SEVERITY } from '../i18n/labels';
import { requiredActionKey } from '../lib/tuv';
import { useApp } from '../store/AppProvider';
import { ACTION_TEXT, FiveStatuses, LastLocation } from './EquipmentListPage';
import { EquipmentDocBoxes } from '../components/shared/DocBox';

type Tab = 'overview' | 'tuv' | 'maintenance' | 'location' | 'documents' | 'timeline';

const NA = () => {
  const { tr } = useLang();
  return <span className="text-slate-400">{tr('غير متوفر', 'Not available')}</span>;
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-50 py-1.5 text-sm last:border-0">
      <span className="shrink-0 text-xs font-bold text-slate-500">{label}</span>
      <span className="min-w-0 break-words text-end font-semibold">{children}</span>
    </div>
  );
}

export default function EquipmentProfilePage() {
  const { id } = useParams();
  const { tr, lang, lbl, date, dateTime, ago, num } = useLang();
  const { views, db, can, fileUrl, save } = useApp();
  const nav = useNavigate();
  const { toast } = useToast();
  const v = views.find((x) => x.e.id === id);
  const [tab, setTab] = useState<Tab>('overview');
  const [dlg, setDlg] = useState<null | 'cert' | 'verify' | 'loc' | 'maint' | 'doc'>(null);

  const certs = useMemo(() => db.tuv_certificates.filter((c) => c.equipment_id === id).sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '') || (b.parsed_expiry_date ?? '').localeCompare(a.parsed_expiry_date ?? '')), [db.tuv_certificates, id]);
  const docs = useMemo(() => db.equipment_documents.filter((d) => d.equipment_id === id && !d.archived).sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at)), [db.equipment_documents, id]);
  const maint = useMemo(() => db.maintenance_records.filter((m) => m.equipment_id === id).sort((a, b) => (b.last_date ?? b.next_date ?? '').localeCompare(a.last_date ?? a.next_date ?? '')), [db.maintenance_records, id]);
  const insp = useMemo(() => db.inspections.filter((m) => m.equipment_id === id).sort((a, b) => b.inspection_date.localeCompare(a.inspection_date)), [db.inspections, id]);
  const safety = useMemo(() => db.safety_issues.filter((m) => m.equipment_id === id).sort((a, b) => b.reported_at.localeCompare(a.reported_at)), [db.safety_issues, id]);
  const locs = useMemo(() => db.equipment_locations.filter((l) => l.equipment_id === id).sort((a, b) => b.reported_at.localeCompare(a.reported_at)), [db.equipment_locations, id]);

  const timeline = useMemo(() => {
    if (!id) return [];
    type Ev = { at: string; kind: string; text: string };
    const ev: Ev[] = [];
    db.equipment_status_history.filter((h) => h.equipment_id === id).forEach((h) => ev.push({ at: h.changed_at, kind: tr('تغيير حالة', 'Status change'), text: `${lbl(OP_STATUS, h.from_status)} → ${lbl(OP_STATUS, h.to_status)} (${h.source}${h.reason ? ` — ${h.reason}` : ''})` }));
    locs.forEach((l) => ev.push({ at: l.reported_at, kind: tr('تحديث موقع', 'Location'), text: `${lbl({ driver_whatsapp: { ar: 'واتساب السائق', en: 'Driver WhatsApp' }, driver_web_checkin: { ar: 'تسجيل ويب', en: 'Web check-in' }, manual: { ar: 'يدوي', en: 'Manual' }, gps_device: { ar: 'جهاز GPS', en: 'GPS device' }, fleet_api: { ar: 'مزود تتبع', en: 'Fleet API' } }, l.source)}${l.place_text ? ` — ${l.place_text}` : ''}` }));
    insp.forEach((i) => ev.push({ at: `${i.inspection_date}T12:00:00Z`, kind: tr('فحص', 'Inspection'), text: `${lbl(INSP_KIND, i.kind)} — ${lbl(INSP_RESULT, i.result)}` }));
    maint.forEach((m) => ev.push({ at: m.updated_at ?? `${m.last_date ?? m.next_date}T12:00:00Z`, kind: tr('صيانة', 'Maintenance'), text: `${lbl(MAINT_TYPE, m.maintenance_type)} — ${m.status}` }));
    certs.forEach((c) => ev.push({ at: c.import_date ?? c.created_at ?? '', kind: tr('شهادة TUV', 'TUV certificate'), text: `${c.original_expiry_text ?? '—'} (${c.source_file ?? ''}${c.source_row ? ` #${c.source_row}` : ''})` }));
    docs.forEach((d) => ev.push({ at: d.uploaded_at, kind: tr('مستند', 'Document'), text: `${lbl(DOC_TYPE, d.doc_type)} — ${d.file_name}` }));
    db.pending_approvals.filter((a) => a.equipment_id === id).forEach((a) => ev.push({ at: a.created_at ?? a.decided_at ?? '', kind: tr('اعتماد', 'Approval'), text: `${a.type} → ${a.status}${a.decision_note ? ` — ${a.decision_note}` : ''}` }));
    db.whatsapp_messages.filter((m) => m.equipment_id === id).forEach((m) => ev.push({ at: m.sent_at, kind: 'WhatsApp', text: `${m.direction === 'outbound' ? '↑' : '↓'} ${m.purpose ?? m.message_type} (${m.delivery_status})` }));
    db.notification_logs.filter((n) => n.equipment_id === id).forEach((n) => ev.push({ at: n.sent_at ?? n.created_at ?? '', kind: tr('تنبيه', 'Notification'), text: `${n.type} → ${n.recipient} (${n.status})` }));
    db.audit_logs.filter((a) => a.entity_id === id && a.entity === 'equipment').forEach((a) => ev.push({ at: a.at, kind: tr('سجل عمليات', 'Audit'), text: `${a.action} — ${a.user_label ?? ''}` }));
    return ev.filter((e) => e.at).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);
  }, [db, id, locs, insp, maint, certs, docs, tr, lbl]);

  if (!v) return <Empty title={tr('المعدة غير موجودة', 'Equipment not found')} action={<Button onClick={() => nav('/equipment')}>{tr('العودة للسجل', 'Back to register')}</Button>} />;
  const e = v.e;
  const cert = v.tuv.cert;
  const loc = v.location.loc;
  const mapMarkers = loc ? [{ id: loc.id, lat: loc.latitude, lng: loc.longitude, color: v.location.freshness === 'recent' ? '#18A76B' : '#F59E0B', label: e.np_number, popup: <div className="text-xs"><b>{e.np_number}</b><br />{dateTime(loc.reported_at)}</div> }] : [];
  const permission = db.location_permissions.filter((p) => p.driver_id === e.assigned_driver_id).sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button className="mb-1 inline-flex items-center gap-1 text-xs font-bold text-brand" onClick={() => nav(-1)}><ArrowRight className="h-3 w-3 rtl:rotate-0 ltr:rotate-180" />{tr('رجوع', 'Back')}</button>
          <div className="text-xs font-bold text-slate-500">EQUIPMENT 360° PROFILE</div>
          <h1 className="text-2xl font-extrabold"><span className="num">{e.np_number}</span> — {e.description}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <OpBadge status={e.operational_status} />
            <AvailabilityBadge a={v.availability} />
            <TuvStatusBadge info={v.tuv} />
            <Countdown info={v.tuv} />
            <VerificationBadge v={v.tuv.verification} />
          </div>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          {can('edit_equipment') && <Button variant="outline" onClick={() => nav(`/equipment/${e.id}/edit`)}><Pencil className="h-4 w-4" />{tr('تعديل', 'Edit')}</Button>}
        </div>
      </div>

      <ReadinessAlerts v={v} />

      <div className="mt-4">
        <Tabs<Tab> value={tab} onChange={setTab} items={[
          { id: 'overview', label: tr('نظرة عامة', 'Overview') },
          { id: 'tuv', label: tr('فحص TUV', 'TUV inspection') },
          { id: 'maintenance', label: tr('الصيانة', 'Maintenance'), count: maint.length + safety.filter((s) => s.status === 'open').length },
          { id: 'location', label: tr('الموقع', 'Location') },
          { id: 'documents', label: tr('المستندات', 'Documents'), count: docs.length },
          { id: 'timeline', label: tr('السجل الزمني', 'Activity timeline') },
        ]} />
      </div>

      <div className="mt-4">
        {tab === 'overview' && (
          <div className="mb-4 space-y-3">
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2"><LastLocation v={v} /></div>
              <FiveStatuses v={v} />
            </Card>
            <EquipmentDocBoxes view={v} />
          </div>
        )}
        {tab === 'overview' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader title={tr('بيانات المعدة', 'Equipment details')} />
              <div className="p-4">
                <Row label="NP#"><span className="num">{e.np_number}</span></Row>
                <Row label={tr('الوصف الأصلي', 'Original description')}>{e.description}</Row>
                <Row label={tr('النوع', 'Type')}>{e.equipment_type}</Row>
                <Row label={tr('الشركة المصنعة', 'Manufacturer')}>{e.manufacturer ?? <NA />}</Row>
                <Row label={tr('الموديل', 'Model')}>{e.model ?? <NA />}</Row>
                <Row label={tr('رقم اللوحة', 'Plate number')}>{e.plate_number ?? <NA />}</Row>
                <Row label={tr('الرقم التسلسلي', 'Serial number')}>{e.serial_number ?? <NA />}</Row>
                <Row label={tr('رقم الشاسيه', 'Chassis number')}>{e.chassis_number ?? <NA />}</Row>
                <Row label={tr('رقم الأصل', 'Asset number')}>{e.asset_number ?? <NA />}</Row>
                <Row label={tr('الإدارة / المقاول', 'Department / Contractor')}>{[e.department, e.contractor].filter(Boolean).join(' / ') || <NA />}</Row>
                <Row label="SL#">{e.sl_number ?? <NA />} {e.sl_number && <span className="text-[10px] text-slate-400">({tr('ليس معرفاً', 'not an ID')})</span>}</Row>
                {e.quality_notes?.length ? <Notice tone="yellow" className="mt-2" title={tr('ملاحظات جودة البيانات', 'Data-quality notes')}>{e.quality_notes.map((n) => <div key={n}>• {n}</div>)}</Notice> : null}
                <Row label={tr('المصدر', 'Source')}>{e.source_file ? `${e.source_file}${e.source_row ? ` · ${tr('صف', 'row')} ${e.source_row}` : ''}` : <NA />}</Row>
                {e.import_date && <Row label={tr('تاريخ الاستيراد', 'Import date')}>{dateTime(e.import_date)}</Row>}
              </div>
            </Card>
            <Card>
              <CardHeader title={tr('الوضع التشغيلي', 'Operational status')} />
              <div className="p-4">
                <Row label={tr('الحالة الحالية', 'Current status')}><OpBadge status={e.operational_status} /></Row>
                <Row label={tr('الجاهزية الفعلية', 'Effective availability')}><AvailabilityBadge a={v.availability} /></Row>
                <Row label={tr('السائق المسند', 'Assigned driver')}>{v.driver?.full_name ?? <NA />}</Row>
                <Row label={tr('المشغل المسند', 'Assigned operator')}>{v.operator?.full_name ?? <NA />}</Row>
                <Row label={tr('المشروع الحالي', 'Current project')}>{v.project?.name ?? <NA />}</Row>
                <Row label={tr('الموقع المسند', 'Assigned site')}>{v.site?.name ?? <NA />}</Row>
                <Row label={tr('آخر نشاط', 'Last activity')}>{e.last_activity_at ? `${dateTime(e.last_activity_at)} (${ago(e.last_activity_at)})` : <NA />}</Row>
                <Row label={tr('حُدِّثت اليوم؟', 'Updated today?')}>{v.updatedToday ? <Badge tone="green">{tr('نعم', 'Yes')}</Badge> : <Badge tone="gray">{tr('لا — الحالة غير مؤكدة', 'No — status unconfirmed')}</Badge>}</Row>
                <Row label={tr('عداد المسافة', 'Odometer')}>{e.odometer != null ? <span className="num">{num(e.odometer)}</span> : <NA />}</Row>
                <Row label={tr('ساعات المحرك', 'Engine hours')}>{e.engine_hours != null ? <span className="num">{num(e.engine_hours)}</span> : <NA />}</Row>
                {can('update_status') && (
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <div className="mb-1 text-xs font-extrabold">{tr('تغيير الحالة التشغيلية', 'Change operational status')}</div>
                    <StatusChanger equipmentId={e.id} />
                  </div>
                )}
              </div>
            </Card>
            <Card>
              <CardHeader title={tr('الفحص والصيانة', 'Inspection & maintenance')} />
              <div className="p-4">
                <Row label={tr('انتهاء TUV', 'TUV expiry')}>{v.tuv.expiry ? <span className="num">{date(v.tuv.expiry)}</span> : <NA />}</Row>
                <Row label={tr('الأيام المتبقية', 'Days remaining')}><Countdown info={v.tuv} /></Row>
                <Row label={tr('الإجراء المطلوب', 'Required action')}>{ACTION_TEXT[requiredActionKey(v.tuv)]?.[lang]}</Row>
                <Row label={tr('الفحص الدوري', 'Periodic inspection')}><InspBadge s={v.inspection.status} /></Row>
                <Row label={tr('الفحص القادم', 'Next inspection')}>{v.inspection.next ? date(v.inspection.next) : <NA />}</Row>
                <Row label={tr('الصيانة', 'Maintenance')}><MaintBadge s={v.maintenance.status} /></Row>
                <Row label={tr('آخر / قادم', 'Last / next')}>{v.maintenance.last ? date(v.maintenance.last) : '—'} / {v.maintenance.next ? date(v.maintenance.next) : '—'}</Row>
                <Row label={tr('ملاحظات سلامة مفتوحة', 'Open safety issues')}>{v.openSafety.length ? <Badge tone="red">{v.openSafety.length}</Badge> : <Badge tone="green">0</Badge>}</Row>
                <Row label={tr('الموقع', 'Location')}><FreshnessBadge f={v.location.freshness} /></Row>
                <div className="mt-3 border-t border-slate-100 pt-3">
                  <div className="mb-1 text-xs font-extrabold">{tr('مراسلة السائق عبر WhatsApp', 'Message the driver via WhatsApp')}</div>
                  <WhatsAppSend equipmentId={e.id} />
                </div>
              </div>
            </Card>
          </div>
        )}

        {tab === 'tuv' && (
          <div className="space-y-4">
            <Notice tone="yellow" title="Not Independently Verified">{tr('تاريخ الانتهاء الظاهر مأخوذ من السجل/Excel وليس إثباتاً لأصالة الشهادة. لا يوجد ربط مباشر مع TÜV AUSTRIA (لا API رسمي مصرح به). التحقق يتم يدوياً بمراجعة الشهادة الأصلية.', 'The expiry date comes from the register/Excel and is not proof the certificate is genuine. There is no direct TÜV AUSTRIA integration (no authorised official API). Verification is manual against the original certificate.')}</Notice>
            <Card>
              <CardHeader title={tr('الشهادة الحالية', 'Current certificate')} actions={<>{can('upload_documents') && <Button size="sm" variant="brand" onClick={() => setDlg('cert')}><Upload className="h-3.5 w-3.5" />{tr('تسجيل / تجديد شهادة', 'Record / renew certificate')}</Button>}{cert && can('verify_certificates') && <Button size="sm" variant="outline" onClick={() => setDlg('verify')}><ShieldCheck className="h-3.5 w-3.5" />{tr('قرار التحقق', 'Verification decision')}</Button>}</>} />
              <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
                <div>
                  <Row label={tr('حالة الانتهاء (من التاريخ)', 'Expiry status (from date)')}><TuvStatusBadge info={v.tuv} /></Row>
                  <Row label={tr('تاريخ الانتهاء', 'Expiry date')}>{v.tuv.expiry ? <span className="num">{date(v.tuv.expiry)}</span> : <NA />}</Row>
                  <Row label={tr('النص الأصلي', 'Original text')}>{cert?.original_expiry_text ? <span className="ltr">{cert.original_expiry_text}</span> : <NA />}</Row>
                  <Row label={tr('رقم الشهادة', 'Certificate no.')}>{cert?.certificate_number ?? <NA />}</Row>
                  <Row label={tr('جهة الفحص', 'Agency')}>{cert?.inspection_agency ?? <NA />}</Row>
                  <Row label={tr('تاريخ الفحص', 'Inspection date')}>{cert?.inspection_date ? date(cert.inspection_date) : <NA />}</Row>
                  <Row label={tr('نتيجة الفحص', 'Result')}>{cert?.inspection_result ? lbl(INSP_RESULT, cert.inspection_result) : <NA />}</Row>
                  <Row label={tr('الفحص القادم', 'Next inspection')}>{cert?.next_inspection_date ? date(cert.next_inspection_date) : <NA />}</Row>
                </div>
                <div>
                  <div className="mb-3 rounded-xl border border-slate-200 p-4 text-center">
                    <div className="mb-1 text-xs font-bold text-slate-500">{tr('عداد الأيام المتبقية', 'Days-remaining counter')}</div>
                    <div className="text-4xl font-extrabold" style={{ color: { green: '#18A76B', yellow: '#CA8A04', orange: '#F59E0B', red: '#E5484D', darkred: '#7F1D1D', gray: '#94A3B8' }[v.tuv.band] }}><span className="num">{v.tuv.days === null ? '—' : num(v.tuv.days)}</span></div>
                    <div className="mt-1"><Countdown info={v.tuv} /></div>
                  </div>
                  <Row label={tr('التحقق من الشهادة', 'Certificate verification')}><VerificationBadge v={v.tuv.verification} /></Row>
                  <Row label={tr('مرجع التحقق', 'Verification ref.')}>{cert?.verification_ref ?? <NA />}</Row>
                  <Row label={tr('جودة البيانات', 'Data quality')}>{lbl(DATA_QUALITY, v.tuv.dataQuality)}</Row>
                  <Row label={tr('ملف الشهادة', 'Certificate file')}>{v.tuv.hasAttachment ? <Badge tone="green">{tr('مرفق', 'Attached')}</Badge> : <Badge tone="orange">{tr('غير مرفق', 'Not attached')}</Badge>}</Row>
                  <Row label={tr('الإجراء المطلوب', 'Required action')}>{ACTION_TEXT[requiredActionKey(v.tuv)]?.[lang]}</Row>
                </div>
              </div>
            </Card>
            <Card>
              <CardHeader title={tr('سجل الشهادات (لا يُحذف شيء)', 'Certificate history (nothing is deleted)')} />
              <div className="overflow-x-auto">
                <table className="tbl">
                  <thead><tr><th>{tr('الانتهاء', 'Expiry')}</th><th>{tr('النص الأصلي', 'Original text')}</th><th>{tr('جودة البيانات', 'Data quality')}</th><th>{tr('التحقق', 'Verification')}</th><th>{tr('المصدر', 'Source')}</th><th>{tr('تاريخ الاستيراد', 'Imported')}</th><th>{tr('حالية', 'Current')}</th></tr></thead>
                  <tbody>
                    {certs.map((c) => (
                      <tr key={c.id}>
                        <td className="num">{c.parsed_expiry_date ?? '—'}</td>
                        <td className="ltr">{c.original_expiry_text ?? '—'}</td>
                        <td>{lbl(DATA_QUALITY, c.data_quality_status)}</td>
                        <td><VerificationBadge v={c.verification_status} /></td>
                        <td className="text-xs">{c.source_file ?? '—'}{c.source_row ? ` #${c.source_row}` : ''}</td>
                        <td className="text-xs">{c.import_date ? dateTime(c.import_date) : '—'}</td>
                        <td>{c.is_current ? <Badge tone="teal">{tr('نعم', 'Yes')}</Badge> : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {certs.length === 0 && <Empty title={tr('لا توجد سجلات شهادات', 'No certificate records')} />}
              </div>
            </Card>
          </div>
        )}

        {tab === 'maintenance' && (
          <div className="space-y-4">
            <Card>
              <CardHeader title={tr('سجل الصيانة', 'Maintenance history')} actions={can('manage_maintenance') && <Button size="sm" variant="brand" onClick={() => setDlg('maint')}><Plus className="h-3.5 w-3.5" />{tr('إضافة', 'Add')}</Button>} />
              <div className="overflow-x-auto">
                <table className="tbl"><thead><tr><th>{tr('النوع', 'Type')}</th><th>{tr('الحالة', 'Status')}</th><th>{tr('آخر', 'Last')}</th><th>{tr('قادم', 'Next')}</th><th>{tr('العداد', 'Odometer')}</th><th>{tr('ملاحظات', 'Notes')}</th></tr></thead>
                  <tbody>{maint.map((m) => <tr key={m.id}><td>{lbl(MAINT_TYPE, m.maintenance_type)}</td><td><MaintBadge s={m.status} /></td><td>{m.last_date ? date(m.last_date) : '—'}</td><td>{m.next_date ? date(m.next_date) : '—'}</td><td className="num">{m.odometer ?? '—'}</td><td>{m.notes ?? '—'}</td></tr>)}</tbody></table>
                {maint.length === 0 && <Empty title={tr('لا توجد سجلات صيانة — الحالة غير معروفة وليست سليمة', 'No maintenance records — status is unknown, not OK')} />}
              </div>
            </Card>
            <SafetyCard equipmentId={e.id} issues={safety} />
            <Card>
              <CardHeader title={tr('الفحوصات', 'Inspections')} />
              <div className="overflow-x-auto">
                <table className="tbl"><thead><tr><th>{tr('التاريخ', 'Date')}</th><th>{tr('النوع', 'Kind')}</th><th>{tr('النتيجة', 'Result')}</th><th>{tr('القادم', 'Next due')}</th><th>{tr('المفتش', 'Inspector')}</th></tr></thead>
                  <tbody>{insp.map((i) => <tr key={i.id}><td>{date(i.inspection_date)}</td><td>{lbl(INSP_KIND, i.kind)}</td><td>{lbl(INSP_RESULT, i.result)}</td><td>{i.next_due_date ? date(i.next_due_date) : '—'}</td><td>{i.inspector ?? '—'}</td></tr>)}</tbody></table>
                {insp.length === 0 && <Empty title={tr('لا توجد فحوصات مسجلة', 'No inspections recorded')} />}
              </div>
            </Card>
          </div>
        )}

        {tab === 'location' && (
          <div className="space-y-4">
            <Notice tone="blue" title={tr('آخر موقع مُبلَّغ عنه — وليس تتبعاً مباشراً', 'Last reported location — not live tracking')}>{tr('يُعرض الموقع الذي أبلغ عنه السائق/المستخدم أو جهاز معتمد مع وقته ومصدره. الموقع القديم لا يُعرض كمباشر.', 'Shows the position reported by a driver/user or approved device with its time and source. A stale location is never presented as live.')}</Notice>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2">{loc ? <MapView markers={mapMarkers} height={360} /> : <Card><Empty icon={<MapPin className="h-8 w-8" />} title={tr('الموقع غير معروف — لم يُسجَّل أي موقع لهذه المعدة', 'Location unknown — nothing has been reported')} /></Card>}</div>
              <Card>
                <CardHeader title={tr('التفاصيل', 'Details')} />
                <div className="p-4">
                  <Row label={tr('الحداثة', 'Freshness')}><FreshnessBadge f={v.location.freshness} /></Row>
                  <Row label={tr('وقت الموقع', 'Timestamp')}>{loc ? `${dateTime(loc.reported_at)} (${ago(loc.reported_at)})` : <NA />}</Row>
                  <Row label={tr('المصدر', 'Source')}>{loc ? <SourceText s={loc.source} /> : <NA />}</Row>
                  <Row label={tr('وصف المكان', 'Place')}>{loc?.place_text ?? <NA />}</Row>
                  <Row label={tr('موافقة السائق', 'Driver consent')}>{e.assigned_driver_id ? (permission ? (permission.granted && !permission.revoked_at ? <Badge tone="green">{tr('ممنوحة', 'Granted')}</Badge> : <Badge tone="orange">{permission.revoked_at ? tr('مسحوبة', 'Withdrawn') : tr('غير ممنوحة', 'Not granted')}</Badge>) : <Badge tone="gray">{tr('لا يوجد سجل', 'No record')}</Badge>) : <NA />}</Row>
                  {can('view_locations') && can('update_status') && <Button className="mt-3 w-full" variant="outline" onClick={() => setDlg('loc')}><MapPin className="h-4 w-4" />{tr('تحديث الموقع يدوياً', 'Manual location update')}</Button>}
                  <div className="mt-3"><WhatsAppSend equipmentId={e.id} /></div>
                </div>
              </Card>
            </div>
            <Card>
              <CardHeader title={tr('سجل المواقع (يُحذف بعد مدة الاحتفاظ)', 'Location history (deleted after the retention period)')} />
              <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>{tr('الوقت', 'Time')}</th><th>{tr('المصدر', 'Source')}</th><th>{tr('المكان', 'Place')}</th><th>{tr('ينتهي الاحتفاظ', 'Retained until')}</th></tr></thead>
                <tbody>{locs.slice(0, 30).map((l) => <tr key={l.id}><td>{dateTime(l.reported_at)}</td><td><SourceText s={l.source} /></td><td>{l.place_text ?? '—'}</td><td className="text-xs">{l.expires_at ? date(l.expires_at.slice(0, 10)) : '—'}</td></tr>)}</tbody></table>
                {locs.length === 0 && <Empty title={tr('لا توجد مواقع', 'No locations')} />}</div>
            </Card>
          </div>
        )}

        {tab === 'documents' && <div className="mb-4"><EquipmentDocBoxes view={v} /></div>}
        {tab === 'documents' && (
          <Card>
            <CardHeader title={tr('المستندات والأرشيف', 'Documents & archive')} actions={can('upload_documents') && <Button size="sm" variant="brand" onClick={() => setDlg('doc')}><Upload className="h-3.5 w-3.5" />{tr('رفع مستند', 'Upload')}</Button>} />
            <div className="overflow-x-auto">
              <table className="tbl"><thead><tr><th>{tr('النوع', 'Type')}</th><th>{tr('الملف', 'File')}</th><th>{tr('رُفع بواسطة', 'Uploaded by')}</th><th>{tr('تاريخ الرفع', 'Uploaded')}</th><th>{tr('انتهاء', 'Expiry')}</th><th>{tr('التحقق', 'Verification')}</th><th /></tr></thead>
                <tbody>{docs.map((d) => (
                  <tr key={d.id}>
                    <td>{lbl(DOC_TYPE, d.doc_type)}</td><td className="ltr font-semibold">{d.file_name}</td><td className="text-xs">{d.uploaded_by ?? '—'}</td><td className="text-xs">{dateTime(d.uploaded_at)}</td><td>{d.expiry_date ? date(d.expiry_date) : '—'}</td>
                    <td>{d.verification_result ? <VerificationBadge v={d.verification_result} /> : '—'}</td>
                    <td className="whitespace-nowrap">
                      <Button size="sm" variant="ghost" onClick={async () => { const u = await fileUrl(d); if (u) window.open(u, '_blank', 'noopener'); else toast(tr('تعذر فتح الملف', 'Cannot open file'), 'error'); }}><ExternalLink className="h-3.5 w-3.5" />{tr('فتح', 'Open')}</Button>
                      {can('manage_inspections') && <Button size="sm" variant="ghost" onClick={() => void save('equipment_documents', { id: d.id, archived: true })}>{tr('أرشفة', 'Archive')}</Button>}
                    </td>
                  </tr>))}</tbody></table>
              {docs.length === 0 && <Empty icon={<FileText className="h-8 w-8" />} title={tr('لا توجد مستندات', 'No documents')} />}
            </div>
          </Card>
        )}

        {tab === 'timeline' && (
          <Card>
            <CardHeader title={tr('السجل الزمني للنشاط', 'Activity timeline')} subtitle={tr('التحديثات، المواقع، الحالة، الفحوصات، الصيانة، التنبيهات، الاعتمادات', 'Updates, locations, status, inspections, maintenance, notifications, approvals')} />
            <ol className="divide-y divide-slate-100">
              {timeline.map((t, i) => (
                <li key={i} className="flex flex-wrap items-start gap-3 px-4 py-2.5 text-sm">
                  <span className="w-40 shrink-0 text-xs text-slate-500">{dateTime(t.at)}</span>
                  <Badge tone="blue">{t.kind}</Badge>
                  <span className="min-w-0 flex-1 break-words">{t.text}</span>
                </li>
              ))}
            </ol>
            {timeline.length === 0 && <Empty title={tr('لا يوجد نشاط', 'No activity')} />}
            {db.pending_approvals.filter((a) => a.equipment_id === e.id && a.status === 'requires_supervisor_review').length > 0 && <div className="border-t p-3 text-xs"><Link to="/whatsapp" className="font-bold text-brand underline">{tr('توجد اعتمادات معلقة', 'Pending approvals')} <ApprovalBadge s="requires_supervisor_review" /></Link></div>}
          </Card>
        )}
      </div>

      <CertificateDialog key={`c-${dlg === 'cert'}`} equipmentId={e.id} open={dlg === 'cert'} onClose={() => setDlg(null)} />
      {cert && <VerifyDialog key={`v-${dlg === 'verify'}`} certId={cert.id} open={dlg === 'verify'} onClose={() => setDlg(null)} />}
      <LocationDialog key={`l-${dlg === 'loc'}`} equipmentId={e.id} open={dlg === 'loc'} onClose={() => setDlg(null)} />
      <MaintenanceDialog key={`m-${dlg === 'maint'}`} equipmentId={e.id} open={dlg === 'maint'} onClose={() => setDlg(null)} />
      <DocumentDialog key={`d-${dlg === 'doc'}`} equipmentId={e.id} open={dlg === 'doc'} onClose={() => setDlg(null)} />
    </div>
  );
}

function SafetyCard({ equipmentId, issues }: { equipmentId: string; issues: import('../data/types').SafetyIssue[] }) {
  const { tr, lbl, dateTime } = useLang();
  const { save, can, user } = useApp();
  const { toast } = useToast();
  const [desc, setDesc] = useState('');
  const [sev, setSev] = useState<'critical' | 'major' | 'minor'>('major');
  const [closing, setClosing] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [evidence, setEvidence] = useState('');
  return (
    <Card>
      <CardHeader title={tr('ملاحظات السلامة', 'Safety issues')} subtitle={tr('ملاحظة حرجة مفتوحة = Safety Hold: لا يمكن تحويل المعدة لحالة جاهزة قبل إغلاقها.', 'An open critical issue = Safety Hold: the equipment cannot be set to ready until it is closed.')} />
      <div className="divide-y divide-slate-100">
        {issues.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
            <Badge tone={s.severity === 'critical' ? 'red' : s.severity === 'major' ? 'orange' : 'gray'}>{lbl(SEVERITY, s.severity)}</Badge>
            <Badge tone={s.status === 'open' ? 'red' : 'green'}>{s.status === 'open' ? tr('مفتوحة', 'Open') : tr('مغلقة', 'Closed')}</Badge>
            <span className="min-w-0 flex-1">{s.description}{s.closure_note ? ` — ${s.closure_note}` : ''}<span className="block text-[11px] text-slate-500">{tr('فتحها', 'Opened by')}: <span className="ltr">{s.reported_by ?? '—'}</span>{s.status === 'closed' && <> · {tr('أغلقها', 'Closed by')}: <span className="ltr">{s.closed_by ?? '—'}</span> {s.closed_at ? dateTime(s.closed_at) : ''}{s.closure_evidence ? ` · ${tr('الدليل', 'Evidence')}: ${s.closure_evidence}` : ''}</>}</span></span>
            <span className="text-xs text-slate-400">{dateTime(s.reported_at)}</span>
            {s.status === 'open' && can('manage_safety') && (closing === s.id ? (
              <div className="flex w-full flex-wrap gap-2"><Input className="min-w-40 flex-1" placeholder={tr('ملاحظة الإغلاق (ما الذي عولج)', 'Closure note (what was fixed)')} value={note} onChange={(e) => setNote(e.target.value)} /><Input className="min-w-40 flex-1" placeholder={tr('دليل المعالجة (مرجع / صورة / تقرير)', 'Evidence of the fix (reference / photo / report)')} value={evidence} onChange={(e) => setEvidence(e.target.value)} /><Button size="sm" variant="success" disabled={!note.trim() || !evidence.trim()} onClick={async () => { try { await save('safety_issues', { id: s.id, status: 'closed', closed_at: new Date().toISOString(), closed_by: user?.email ?? null, closure_note: note.trim(), closure_evidence: evidence.trim() }, { audit: 'safety_issue_closed' }); setClosing(null); setNote(''); setEvidence(''); toast(tr('أُغلقت الملاحظة وارتفع سبب المنع. إعادة الجاهزية قرار منفصل من المخوّل.', 'Closed — the hold reason is lifted. Returning to ready is a separate authorised decision.')); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); } }}>{tr('تأكيد الإغلاق', 'Confirm')}</Button></div>
            ) : <Button size="sm" variant="outline" onClick={() => setClosing(s.id)}>{tr('إغلاق', 'Close')}</Button>)}
          </div>
        ))}
        {issues.length === 0 && <Empty title={tr('لا توجد ملاحظات سلامة', 'No safety issues')} />}
      </div>
      {can('manage_safety') && (
        <div className="grid grid-cols-1 gap-2 border-t border-slate-100 p-3 sm:grid-cols-[auto_1fr_auto]">
          <Select value={sev} onChange={(e) => setSev(e.target.value as typeof sev)} className="sm:w-32"><option value="critical">{tr('حرج', 'Critical')}</option><option value="major">{tr('مهم', 'Major')}</option><option value="minor">{tr('بسيط', 'Minor')}</option></Select>
          <Textarea rows={1} placeholder={tr('وصف الملاحظة', 'Issue description')} value={desc} onChange={(e) => setDesc(e.target.value)} />
          <Button variant="danger" disabled={!desc.trim()} onClick={async () => { await save('safety_issues', { equipment_id: equipmentId, severity: sev, status: 'open', description: desc.trim(), reported_at: new Date().toISOString(), reported_by: user?.email ?? null }, { audit: 'safety_issue_opened' }); setDesc(''); toast(tr('سُجلت الملاحظة', 'Issue logged')); }}>{tr('تسجيل ملاحظة', 'Log issue')}</Button>
        </div>
      )}
    </Card>
  );
}

void Field;

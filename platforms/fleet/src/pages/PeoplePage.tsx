import { Pencil, Plus, ShieldCheck, ShieldOff } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DataTable, type Col } from '../components/shared/DataTable';
import { DutyBadge } from '../components/shared/badges';
import { KpiCard } from '../components/shared/Kpi';
import { Badge, Button, Card, Field, Input, Modal, Notice, PageTitle, Select, useToast } from '../components/ui/ui';
import { DUTY_STATUSES, type Driver, type DutyStatus, type LocationPermission } from '../data/types';
import { useLang } from '../i18n';
import { DUTY } from '../i18n/labels';
import { isSameRiyadhDay } from '../lib/dates';
import { normalizePhone } from '../lib/whatsapp';
import { useApp } from '../store/AppProvider';

type Row = { d: Driver; equipment: string[]; consent: 'granted' | 'withdrawn' | 'declined' | 'none'; perm?: LocationPermission; lastLoc?: string };

export default function PeoplePage({ kind }: { kind: 'drivers' | 'operators' }) {
  const { tr, lang, dateTime, ago, num } = useLang();
  const { db, can, now, save, audit, user } = useApp();
  const { toast } = useToast();
  const [edit, setEdit] = useState<Partial<Driver> | null>(null);
  const [consentFor, setConsentFor] = useState<Row | null>(null);
  const list = db[kind];
  const key = kind === 'drivers' ? 'assigned_driver_id' : 'assigned_operator_id';

  const rows: Row[] = useMemo(() => list.map((d) => {
    const perms = db.location_permissions.filter((p) => p.driver_id === d.id).sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
    const p = perms[0];
    const eq = db.equipment.filter((e) => e[key] === d.id);
    const locs = db.equipment_locations.filter((l) => l.driver_id === d.id).map((l) => l.reported_at).sort().pop();
    return { d, equipment: eq.map((e) => e.np_number), perm: p, consent: !p ? 'none' : p.granted && !p.revoked_at ? 'granted' : p.revoked_at ? 'withdrawn' : 'declined', lastLoc: locs };
  }), [list, db.location_permissions, db.equipment, db.equipment_locations, key]);

  const active = rows.filter((r) => r.d.active);
  const k = {
    total: active.length,
    onDuty: active.filter((r) => ['on_duty', 'driving', 'at_site'].includes(r.d.duty_status)).length,
    available: active.filter((r) => r.equipment.length === 0 && r.d.duty_status !== 'unavailable').length,
    notUpdated: active.filter((r) => !isSameRiyadhDay(r.d.last_checkin_at, now)).length,
    consent: active.filter((r) => r.consent === 'granted').length,
    noConsent: active.filter((r) => r.consent !== 'granted').length,
  };

  const cols: Col<Row>[] = [
    { key: 'name', header: tr('الاسم', 'Name'), value: (r) => r.d.full_name, render: (r) => <span className="font-bold">{r.d.full_name}{!r.d.active && <Badge tone="gray" className="ms-1">{tr('غير نشط', 'inactive')}</Badge>}</span> },
    { key: 'emp', header: tr('الرقم الوظيفي', 'Employee no.'), value: (r) => r.d.employee_number, render: (r) => <span className="num">{r.d.employee_number ?? '—'}</span> },
    { key: 'wa', header: 'WhatsApp', value: (r) => r.d.whatsapp_number, render: (r) => (can('view_driver_contacts') ? <span className="num">{r.d.whatsapp_number ?? '—'}</span> : '••••'), hideOnMobile: true },
    { key: 'eq', header: tr('المعدات المسندة', 'Assigned equipment'), value: (r) => r.equipment.join(' '), render: (r) => <span className="num">{r.equipment.join(', ') || '—'}</span> },
    { key: 'proj', header: tr('المشروع', 'Project'), value: (r) => db.projects.find((p) => p.id === r.d.project_id)?.name ?? '', hideOnMobile: true },
    { key: 'lic', header: tr('الرخصة', 'Licence'), value: (r) => r.d.license_expiry ?? '', render: (r) => (r.d.license_expiry ? <span className={`num ${r.d.license_expiry < now.toISOString().slice(0, 10) ? 'font-bold text-danger' : ''}`}>{r.d.license_type ?? ''} {r.d.license_expiry}</span> : '—'), hideOnMobile: true },
    { key: 'duty', header: tr('حالة الدوام', 'Duty status'), value: (r) => r.d.duty_status, render: (r) => <DutyBadge s={r.d.duty_status} /> },
    { key: 'chk', header: tr('آخر تسجيل', 'Last check-in'), value: (r) => r.d.last_checkin_at ?? '', render: (r) => (r.d.last_checkin_at ? <span title={dateTime(r.d.last_checkin_at)}>{ago(r.d.last_checkin_at)}</span> : <span className="text-slate-400">{tr('لا يوجد', 'None')}</span>) },
    { key: 'loc', header: tr('آخر موقع مُبلَّغ', 'Last reported location'), value: (r) => r.lastLoc ?? '', render: (r) => (r.lastLoc ? ago(r.lastLoc) : '—'), hideOnMobile: true },
    { key: 'consent', header: tr('موافقة الموقع', 'Location consent'), value: (r) => r.consent, render: (r) => <Badge tone={r.consent === 'granted' ? 'green' : r.consent === 'none' ? 'gray' : 'orange'}>{{ granted: tr('ممنوحة', 'Granted'), withdrawn: tr('مسحوبة', 'Withdrawn'), declined: tr('غير موافق', 'Declined'), none: tr('لا يوجد سجل', 'No record') }[r.consent]}</Badge> },
    { key: 'act', header: '', value: () => '', noExport: true, sortable: false, render: (r) => (
      <div className="flex gap-1">
        {can('manage_drivers') && <Button size="sm" variant="ghost" onClick={() => setEdit(r.d)} aria-label="edit"><Pencil className="h-3.5 w-3.5" /></Button>}
        {can('manage_drivers') && <Button size="sm" variant="ghost" onClick={() => setConsentFor(r)} aria-label="consent"><ShieldCheck className="h-3.5 w-3.5" /></Button>}
      </div>) },
  ];

  const title = kind === 'drivers' ? tr('إدارة السائقين', 'Driver Management') : tr('إدارة المشغلين', 'Operator Management');
  const phoneErr = edit?.whatsapp_number && normalizePhone(edit.whatsapp_number).length < 11;

  return (
    <div>
      <PageTitle title={title} subtitle={tr('الموقع لا يُجمع إلا بموافقة واضحة؛ عدم المشاركة ليس مخالفة تلقائية بل يخضع لسياسة الشركة.', 'Location is only collected with clear consent; not sharing is not an automatic violation — it follows company policy.')} actions={can('manage_drivers') && <Button variant="brand" onClick={() => setEdit({ active: true, duty_status: 'off_duty' })}><Plus className="h-4 w-4" />{tr('إضافة', 'Add')}</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiCard label={tr('الإجمالي', 'Total')} value={num(k.total)} tone="navy" />
        <KpiCard label={tr('في العمل', 'On duty')} value={num(k.onDuty)} tone="green" />
        <KpiCard label={tr('المتاحون (بلا معدة)', 'Available (no equipment)')} value={num(k.available)} tone="teal" />
        <KpiCard label={tr('لم يحدثوا موقفهم اليوم', 'No update today')} value={num(k.notUpdated)} tone="orange" />
        <KpiCard label={tr('وافقوا على مشاركة الموقع', 'Consented to location')} value={num(k.consent)} tone="green" />
        <KpiCard label={tr('لم يوافقوا / سحبوا / بلا سجل', 'Not consented / withdrawn / none')} value={num(k.noConsent)} tone="gray" />
      </div>
      <Card>
        {list.length === 0 && <div className="p-4"><Notice>{tr('لا يوجد سجل بعد. أضف السجلات يدوياً أو استوردها — لا تُنشأ بيانات افتراضية.', 'Nothing registered yet. Add records manually — no placeholder data is created.')}</Notice></div>}
        <DataTable columns={cols} rows={rows} rowKey={(r) => r.d.id} exportName={kind} title={title} />
      </Card>

      <Modal open={!!edit} onClose={() => setEdit(null)} wide title={edit?.id ? tr('تعديل', 'Edit') : tr('إضافة', 'Add')} footer={<><Button variant="outline" onClick={() => setEdit(null)}>{tr('إلغاء', 'Cancel')}</Button><Button variant="brand" disabled={!edit?.full_name?.trim() || !!phoneErr} onClick={async () => {
        if (!edit) return;
        const row = { ...edit, whatsapp_number: edit.whatsapp_number ? normalizePhone(edit.whatsapp_number) : null, mobile_number: edit.mobile_number ? normalizePhone(edit.mobile_number) : null } as Partial<Driver>;
        await save(kind, row);
        toast(tr('تم الحفظ', 'Saved')); setEdit(null);
      }}>{tr('حفظ', 'Save')}</Button></>}>
        {edit && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={tr('الاسم', 'Full name')} required><Input value={edit.full_name ?? ''} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></Field>
            <Field label={tr('الرقم الوظيفي', 'Employee number')}><Input dir="ltr" value={edit.employee_number ?? ''} onChange={(e) => setEdit({ ...edit, employee_number: e.target.value })} /></Field>
            <Field label={tr('رقم الجوال', 'Mobile')}><Input dir="ltr" value={edit.mobile_number ?? ''} onChange={(e) => setEdit({ ...edit, mobile_number: e.target.value })} placeholder="05xxxxxxxx" /></Field>
            <Field label={tr('رقم WhatsApp', 'WhatsApp number')} hint={phoneErr ? tr('رقم غير صالح', 'Invalid number') : tr('بصيغة دولية مثل 9665xxxxxxxx — لمطابقة هوية المرسل', 'International format e.g. 9665xxxxxxxx — used to match the sender')}><Input dir="ltr" value={edit.whatsapp_number ?? ''} onChange={(e) => setEdit({ ...edit, whatsapp_number: e.target.value })} placeholder="9665xxxxxxxx" /></Field>
            <Field label={tr('نوع الرخصة', 'Licence type')}><Input value={edit.license_type ?? ''} onChange={(e) => setEdit({ ...edit, license_type: e.target.value })} /></Field>
            <Field label={tr('انتهاء الرخصة', 'Licence expiry')}><Input type="date" value={edit.license_expiry ?? ''} onChange={(e) => setEdit({ ...edit, license_expiry: e.target.value || null })} /></Field>
            <Field label={tr('المشروع', 'Project')}><Select value={edit.project_id ?? ''} onChange={(e) => setEdit({ ...edit, project_id: e.target.value || null })}><option value="">—</option>{db.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label={tr('الموقع', 'Site')}><Select value={edit.site_id ?? ''} onChange={(e) => setEdit({ ...edit, site_id: e.target.value || null })}><option value="">—</option>{db.sites.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label={tr('حالة الدوام', 'Duty status')}><Select value={edit.duty_status ?? 'off_duty'} onChange={(e) => setEdit({ ...edit, duty_status: e.target.value as DutyStatus })}>{DUTY_STATUSES.map((s) => <option key={s} value={s}>{DUTY[s][lang]}</option>)}</Select></Field>
            <Field label={tr('نشط', 'Active')}><Select value={edit.active === false ? 'no' : 'yes'} onChange={(e) => setEdit({ ...edit, active: e.target.value === 'yes' })}><option value="yes">{tr('نعم', 'Yes')}</option><option value="no">{tr('لا', 'No')}</option></Select></Field>
          </div>
        )}
      </Modal>

      <Modal open={!!consentFor} onClose={() => setConsentFor(null)} title={tr('موافقة مشاركة الموقع', 'Location-sharing consent')} footer={<Button variant="outline" onClick={() => setConsentFor(null)}>{tr('إغلاق', 'Close')}</Button>}>
        {consentFor && (
          <div className="space-y-3 text-sm">
            <div className="font-extrabold">{consentFor.d.full_name}</div>
            <Notice title={tr('الغرض والاحتفاظ والاطلاع', 'Purpose, retention, visibility')}>
              {tr(`الغرض: تحديث موقع المعدة المسندة لأغراض إدارة الأسطول. الاحتفاظ: حسب سياسة الشركة (الافتراضي 90 يوماً). يطلع عليها: مدير النظام، مدير اللوجستيات، مشرف الأسطول فقط. لا تتبع خفي ولا خارج نطاق العمل.`, 'Purpose: update the assigned equipment position for fleet management. Retention: per company policy (default 90 days). Visible to: admin, logistics manager, fleet supervisor only. No covert tracking, none outside work scope.')}
            </Notice>
            <div>{tr('الحالة الحالية', 'Current state')}: <b>{consentFor.consent}</b>{consentFor.perm?.granted_at ? ` — ${dateTime(consentFor.perm.granted_at)} (${consentFor.perm.channel})` : ''}</div>
            <div className="flex flex-wrap gap-2">
              <Button variant="success" disabled={consentFor.consent === 'granted'} onClick={async () => {
                await save('location_permissions', { driver_id: consentFor.d.id, granted: true, purpose: 'تحديث موقع المعدة المسندة لأغراض إدارة الأسطول', scope: 'during_shift', channel: 'paper', policy_version: '2026-11', retention_days: 90, visible_to: ['admin', 'logistics_manager', 'fleet_supervisor'], granted_at: new Date().toISOString(), revoked_at: null });
                await audit('consent_recorded', 'drivers', consentFor.d.id, { by: user?.email, channel: 'paper' }); toast(tr('سُجلت الموافقة', 'Consent recorded')); setConsentFor(null);
              }}><ShieldCheck className="h-4 w-4" />{tr('تسجيل موافقة (ورقية/أخرى)', 'Record consent (paper/other)')}</Button>
              <Button variant="danger" disabled={consentFor.consent !== 'granted'} onClick={async () => {
                if (consentFor.perm) await save('location_permissions', { id: consentFor.perm.id, granted: false, revoked_at: new Date().toISOString() });
                await audit('consent_withdrawn', 'drivers', consentFor.d.id, { by: user?.email }); toast(tr('سُحبت الموافقة', 'Consent withdrawn')); setConsentFor(null);
              }}><ShieldOff className="h-4 w-4" />{tr('تسجيل سحب الموافقة', 'Record withdrawal')}</Button>
            </div>
            <p className="text-[11px] text-slate-500">{tr('السائق يستطيع سحب الموافقة بنفسه بإرسال كلمة «إيقاف» على واتساب.', 'The driver can withdraw consent by sending "STOP" on WhatsApp.')}</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

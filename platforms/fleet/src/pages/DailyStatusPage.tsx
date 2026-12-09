import { Pencil } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DataTable, type Col } from '../components/shared/DataTable';
import { FilterBar } from '../components/shared/FilterBar';
import { WhatsAppSend } from '../components/shared/dialogs';
import { InspBadge, MaintBadge, OpBadge } from '../components/shared/badges';
import { KpiCard } from '../components/shared/Kpi';
import { Badge, Button, Card, Field, Input, Modal, Notice, PageTitle, Select, Textarea, useToast } from '../components/ui/ui';
import { OPERATIONAL_STATUSES, type DailyEquipmentStatus, type OperationalStatus } from '../data/types';
import { useLang } from '../i18n';
import { OP_STATUS } from '../i18n/labels';
import { todayInRiyadh } from '../lib/dates';
import type { EquipmentView } from '../lib/readiness';
import { useApp } from '../store/AppProvider';
import { useFilters } from '../store/FilterContext';

export default function DailyStatusPage() {
  const { tr, lang, dateTime, num } = useLang();
  const { db, can, now, save, setEquipmentStatus, user } = useApp();
  const { filtered } = useFilters();
  const { toast } = useToast();
  const today = todayInRiyadh(now);
  const [date, setDate] = useState(today);
  const [edit, setEdit] = useState<EquipmentView | null>(null);
  const [f, setF] = useState<Partial<DailyEquipmentStatus>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const dayRows = useMemo(() => new Map(db.daily_equipment_status.filter((d) => d.status_date === date).map((d) => [d.equipment_id, d])), [db.daily_equipment_status, date]);
  const lastRow = useMemo(() => {
    const m = new Map<string, DailyEquipmentStatus>();
    for (const d of db.daily_equipment_status) { const c = m.get(d.equipment_id); if (!c || d.status_date > c.status_date) m.set(d.equipment_id, d); }
    return m;
  }, [db.daily_equipment_status]);
  const updatedCount = filtered.filter((v) => dayRows.has(v.e.id)).length;

  type R = { v: EquipmentView; d?: DailyEquipmentStatus; last?: DailyEquipmentStatus };
  const rows: R[] = filtered.map((v) => ({ v, d: dayRows.get(v.e.id), last: lastRow.get(v.e.id) }));

  const cols: Col<R>[] = [
    { key: 'np', header: 'NP#', value: (r) => r.v.e.np_number, render: (r) => <Link to={`/equipment/${r.v.e.id}`} className="num font-bold text-brand">{r.v.e.np_number}</Link> },
    { key: 'type', header: tr('النوع', 'Type'), value: (r) => r.v.e.equipment_type, hideOnMobile: true },
    { key: 'drv', header: tr('السائق', 'Driver'), value: (r) => r.v.driver?.full_name ?? '', hideOnMobile: true },
    { key: 'proj', header: tr('المشروع / الموقع', 'Project / site'), value: (r) => [r.v.project?.name, r.v.site?.name].filter(Boolean).join(' / '), hideOnMobile: true },
    { key: 'st', header: tr(`الحالة (${date})`, `Status (${date})`), value: (r) => r.d?.current_status ?? '', render: (r) => (r.d ? <OpBadge status={r.d.current_status} /> : <Badge tone="orange">{tr('لم يُحدَّث — الحالة غير مؤكدة', 'Not updated — unconfirmed')}</Badge>) },
    { key: 'last', header: tr('آخر حالة معروفة', 'Last known'), value: (r) => r.last?.current_status ?? r.v.e.operational_status, render: (r) => <span className="inline-flex items-center gap-1"><OpBadge status={r.last?.current_status ?? r.v.e.operational_status} />{r.last && <span className="text-[10px] text-slate-400">{r.last.status_date}</span>}</span> },
    { key: 'wh', header: tr('ساعات العمل', 'Working hrs'), value: (r) => r.d?.working_hours, render: (r) => <span className="num">{r.d?.working_hours ?? '—'}</span> },
    { key: 'eh', header: tr('ساعات المحرك', 'Engine hrs'), value: (r) => r.d?.engine_hours ?? r.v.e.engine_hours, render: (r) => <span className="num">{r.d?.engine_hours ?? r.v.e.engine_hours ?? '—'}</span>, hideOnMobile: true },
    { key: 'insp', header: tr('الفحص', 'Inspection'), value: (r) => r.v.inspection.status, render: (r) => <InspBadge s={r.v.inspection.status} />, hideOnMobile: true },
    { key: 'mnt', header: tr('الصيانة', 'Maintenance'), value: (r) => r.v.maintenance.status, render: (r) => <MaintBadge s={r.v.maintenance.status} />, hideOnMobile: true },
    { key: 'loc', header: tr('الموقع', 'Location'), value: (r) => r.d?.location_text ?? r.v.location.loc?.place_text ?? '', hideOnMobile: true },
    { key: 'why', header: tr('سبب التوقف', 'Stop reason'), value: (r) => r.d?.stop_reason, hideOnMobile: true },
    { key: 'act', header: tr('الإجراء المطلوب', 'Required action'), value: (r) => r.d?.required_action ?? (r.d ? '' : tr('طلب تحديث الموقف', 'Request status update')), hideOnMobile: true },
    { key: 'by', header: tr('بواسطة / وقت', 'Updated by / at'), value: (r) => `${r.d?.updated_by ?? ''} ${r.d?.updated_at ?? ''}`, render: (r) => (r.d ? <span className="text-xs">{r.d.updated_by ?? r.d.source}<br />{r.d.updated_at ? dateTime(r.d.updated_at) : ''} · {r.d.source}</span> : '—'), hideOnMobile: true },
    { key: 'e', header: '', noExport: true, sortable: false, value: () => '', render: (r) => can('update_status') ? <Button size="sm" variant="outline" onClick={() => { setEdit(r.v); setMsg(null); setF(r.d ?? { current_status: r.v.e.operational_status === 'unknown' ? 'available' : r.v.e.operational_status }); }}><Pencil className="h-3.5 w-3.5" /></Button> : null },
  ];

  const submit = async () => {
    if (!edit || !f.current_status) return;
    setMsg(null);
    const wh = f.working_hours;
    if (wh != null && (wh < 0 || wh > 24)) return setMsg(tr('ساعات العمل بين 0 و 24', 'Working hours must be 0–24'));
    if (date === today && f.current_status !== edit.e.operational_status) {
      const r = await setEquipmentStatus(edit.e.id, f.current_status, { source: 'manual', reason: f.remarks ?? undefined });
      if (!r.ok && 'blocked' in r) return setMsg(tr('الحالة ممنوعة بسبب مانع سلامة/صيانة قائم.', 'Status blocked by an open safety/maintenance hold.'));
      if (!r.ok && 'needsReason' in r) return setMsg(tr('هذه الحالة تتجاوز مانعاً (مثل TUV منتهٍ): اكتب سبب/مرجع المراجعة في «الملاحظات» ثم احفظ.', 'This status overrides a block (e.g. expired TUV): enter the review reason/reference in "Remarks" and save again.'));
      if (r.ok && r.pending) toast(tr('أُرسل تغيير الحالة لاعتماد المشرف', 'Status change sent for supervisor approval'), 'info');
    }
    await save('daily_equipment_status', { ...f, id: dayRows.get(edit.e.id)?.id, status_date: date, equipment_id: edit.e.id, driver_id: edit.e.assigned_driver_id ?? null, project_id: edit.e.project_id ?? null, site_id: edit.e.site_id ?? null, inspection_status: edit.inspection.status, maintenance_status: edit.maintenance.status, source: 'manual' } as DailyEquipmentStatus);
    await save('equipment', { id: edit.e.id, last_activity_at: new Date().toISOString() });
    toast(tr('تم حفظ التحديث اليومي', 'Daily update saved'));
    setEdit(null);
  };

  return (
    <div>
      <PageTitle title="DAILY EQUIPMENT STATUS" subtitle={tr('المعدات التي لم يُحدَّث موقفها لا تُعد متوقفة — تُعرض «غير مؤكدة».', 'Equipment without an update is not assumed stopped — it is shown as unconfirmed.')} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label={tr('إجمالي المعدات', 'Equipment')} value={num(filtered.length)} tone="navy" />
        <KpiCard label={tr('حُدِّثت في هذا اليوم', 'Updated on this date')} value={num(updatedCount)} tone="green" />
        <KpiCard label={tr('لم تُحدَّث', 'Not updated')} value={num(filtered.length - updatedCount)} tone="orange" />
        <Card className="p-3"><Field label={tr('التاريخ', 'Date')}><Input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value || today)} /></Field></Card>
      </div>
      <Notice className="mb-3">{tr('طرق التحديث: إدخال يدوي (هنا)، استيراد Excel (مركز الاستيراد → الحالة اليومية)، رد السائق عبر WhatsApp، مزامنة SharePoint، أو GPS معتمد.', 'Update methods: manual entry (here), Excel import (Import Center → Daily status), driver WhatsApp reply, SharePoint sync, approved GPS.')}</Notice>
      <FilterBar compact show={['equipment', 'operational', 'driver']} />
      <Card>
        <DataTable columns={rows.length ? cols : cols} rows={rows} rowKey={(r) => r.v.e.id} exportName={`daily-status-${date}`} title={tr(`الحالة اليومية — ${date}`, `Daily status — ${date}`)} rowClass={(r) => (r.d ? undefined : 'bg-warning/5')} pageSize={30} />
      </Card>

      <Modal open={!!edit} onClose={() => setEdit(null)} wide title={edit ? `${edit.e.np_number} — ${date}` : ''} footer={<><Button variant="outline" onClick={() => setEdit(null)}>{tr('إلغاء', 'Cancel')}</Button><Button variant="brand" onClick={submit}>{tr('حفظ', 'Save')}</Button></>}>
        {edit && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {msg && <Notice tone="red" className="sm:col-span-2">{msg}</Notice>}
            <Field label={tr('الحالة الحالية', 'Current status')} required><Select value={f.current_status ?? ''} onChange={(e) => setF({ ...f, current_status: e.target.value as OperationalStatus })}>{OPERATIONAL_STATUSES.map((s) => <option key={s} value={s}>{OP_STATUS[s][lang]}</option>)}</Select></Field>
            <Field label={tr('ساعات العمل', 'Working hours')}><Input type="number" min={0} max={24} step="0.5" dir="ltr" value={f.working_hours ?? ''} onChange={(e) => setF({ ...f, working_hours: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
            <Field label={tr('ساعات المحرك', 'Engine hours')}><Input type="number" min={0} dir="ltr" value={f.engine_hours ?? ''} onChange={(e) => setF({ ...f, engine_hours: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
            <Field label={tr('الموقع (وصف)', 'Location (text)')}><Input value={f.location_text ?? ''} onChange={(e) => setF({ ...f, location_text: e.target.value })} /></Field>
            <Field label={tr('سبب التوقف', 'Stop reason')}><Input value={f.stop_reason ?? ''} onChange={(e) => setF({ ...f, stop_reason: e.target.value })} /></Field>
            <Field label={tr('الإجراء المطلوب', 'Required action')}><Input value={f.required_action ?? ''} onChange={(e) => setF({ ...f, required_action: e.target.value })} /></Field>
            <Field label={tr('ملاحظات', 'Remarks')} className="sm:col-span-2"><Textarea value={f.remarks ?? ''} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
            <div className="sm:col-span-2"><div className="mb-1 text-xs font-bold text-slate-500">{tr('طلب التحديث من السائق عبر WhatsApp', 'Request the update from the driver via WhatsApp')}</div><WhatsAppSend equipmentId={edit.e.id} /></div>
            <p className="text-[11px] text-slate-500 sm:col-span-2">{tr(`سيُسجَّل: ${user?.email ?? ''} — المصدر: يدوي.`, `Recorded as: ${user?.email ?? ''} — source: manual.`)}</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

import { AlertTriangle, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DataTable, type Col } from '../components/shared/DataTable';
import { KpiCard } from '../components/shared/Kpi';
import { OpBadge } from '../components/shared/badges';
import { Badge, Button, Card, CardHeader, Empty, Field, Input, Modal, Notice, PageTitle, Select, Textarea, useToast } from '../components/ui/ui';
import type { EquipmentAssignment } from '../data/types';
import { useLang } from '../i18n';
import { ASSIGN_STATUS } from '../i18n/labels';
import { allConflicts, findConflicts } from '../lib/assignments';
import { todayInRiyadh } from '../lib/dates';
import { useApp } from '../store/AppProvider';

export default function AssignmentsPage() {
  const { tr, lbl, date, num } = useLang();
  const { db, views, can, save, now } = useApp();
  const { toast } = useToast();
  const today = todayInRiyadh(now);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Partial<EquipmentAssignment>>({ status: 'active', start_date: today });
  const [ack, setAck] = useState(false);
  const eqName = (id: string) => db.equipment.find((e) => e.id === id)?.np_number ?? '—';

  const conflicts = useMemo(() => allConflicts(db.equipment_assignments), [db.equipment_assignments]);
  const live = db.equipment_assignments.filter((a) => a.status === 'active' || a.status === 'planned');
  const assignedIds = new Set(live.filter((a) => a.start_date <= today && (!a.end_date || a.end_date >= today)).map((a) => a.equipment_id));
  const unassigned = views.filter((v) => !assignedIds.has(v.e.id) && !v.e.project_id);
  const byProject = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of views) m.set(v.e.project_id ?? 'none', (m.get(v.e.project_id ?? 'none') ?? 0) + 1);
    return [...m.entries()];
  }, [views]);
  const bySite = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of views) m.set(v.e.site_id ?? 'none', (m.get(v.e.site_id ?? 'none') ?? 0) + 1);
    return [...m.entries()];
  }, [views]);

  const candidate = f.equipment_id && f.start_date ? { id: f.id ?? 'new', equipment_id: f.equipment_id, driver_id: f.driver_id ?? null, operator_id: f.operator_id ?? null, start_date: f.start_date, end_date: f.end_date ?? null, status: f.status ?? 'active' } : null;
  const conflict = candidate ? findConflicts(db.equipment_assignments, candidate) : [];
  const view = views.find((v) => v.e.id === f.equipment_id);
  const blocked = view && view.readiness.level === 'blocked';

  const cols: Col<EquipmentAssignment>[] = [
    { key: 'e', header: 'NP#', value: (a) => eqName(a.equipment_id), render: (a) => <Link to={`/equipment/${a.equipment_id}`} className="num font-bold text-brand">{eqName(a.equipment_id)}</Link> },
    { key: 'd', header: tr('السائق', 'Driver'), value: (a) => db.drivers.find((d) => d.id === a.driver_id)?.full_name ?? '' },
    { key: 'o', header: tr('المشغل', 'Operator'), value: (a) => db.operators.find((d) => d.id === a.operator_id)?.full_name ?? '', hideOnMobile: true },
    { key: 'p', header: tr('المشروع', 'Project'), value: (a) => db.projects.find((p) => p.id === a.project_id)?.name ?? '' },
    { key: 's', header: tr('الموقع', 'Site'), value: (a) => db.sites.find((p) => p.id === a.site_id)?.name ?? '', hideOnMobile: true },
    { key: 'st', header: tr('من', 'From'), value: (a) => a.start_date, render: (a) => date(a.start_date) },
    { key: 'en', header: tr('إلى', 'To'), value: (a) => a.end_date, render: (a) => (a.end_date ? date(a.end_date) : tr('مفتوح', 'open')) },
    { key: 'stat', header: tr('الحالة', 'Status'), value: (a) => a.status, render: (a) => <Badge tone={a.status === 'active' ? 'green' : a.status === 'planned' ? 'blue' : 'gray'}>{lbl(ASSIGN_STATUS, a.status)}</Badge> },
    { key: 'sup', header: tr('المشرف', 'Supervisor'), value: (a) => a.supervisor, hideOnMobile: true },
    { key: 'x', header: '', noExport: true, sortable: false, value: () => '', render: (a) => (a.status === 'active' || a.status === 'planned') && can('manage_assignments') ? <Button size="sm" variant="ghost" onClick={() => void save('equipment_assignments', { id: a.id, status: 'completed', end_date: a.end_date ?? today })}>{tr('إنهاء', 'End')}</Button> : null },
  ];

  const submit = async () => {
    if (!f.equipment_id || !f.start_date) return;
    const a = await save('equipment_assignments', { ...f, status: f.status ?? 'active' } as EquipmentAssignment);
    // keep the register in step with an active assignment (driver/project/site shown on the equipment)
    if (a.status === 'active' && a.start_date <= today) await save('equipment', { id: a.equipment_id, assigned_driver_id: a.driver_id ?? null, assigned_operator_id: a.operator_id ?? null, project_id: a.project_id ?? undefined, site_id: a.site_id ?? null });
    toast(tr('تم حفظ التكليف', 'Assignment saved'));
    setOpen(false); setF({ status: 'active', start_date: today }); setAck(false);
  };

  return (
    <div>
      <PageTitle title={tr('توزيع المعدات على المشروعات والمواقع', 'Equipment Assignment Management')} actions={can('manage_assignments') && <Button variant="brand" onClick={() => setOpen(true)}><Plus className="h-4 w-4" />{tr('تكليف جديد', 'New assignment')}</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard label={tr('إجمالي المعدات', 'Total equipment')} value={num(views.length)} tone="navy" />
        <KpiCard label={tr('غير مسندة', 'Unassigned')} value={num(unassigned.length)} tone="gray" />
        <KpiCard label={tr('متاحة (جاهزة)', 'Available (ready)')} value={num(views.filter((v) => v.availability === 'ready').length)} tone="green" />
        <KpiCard label={tr('تحت الصيانة', 'Under maintenance')} value={num(views.filter((v) => v.availability === 'maintenance').length)} tone="orange" />
        <KpiCard label={tr('تكليفات متعارضة', 'Conflicting assignments')} value={num(conflicts.length)} tone={conflicts.length ? 'red' : 'green'} />
      </div>

      {conflicts.length > 0 && (
        <Notice tone="red" className="mb-4" title={tr('تعارض في مواعيد التكليف', 'Assignment date conflicts')}>
          {conflicts.map((c, i) => <div key={i}>• {c.kind === 'equipment' ? tr('نفس المعدة', 'Same equipment') : tr('نفس السائق/المشغل', 'Same driver/operator')}: <b className="num">{eqName(c.a.equipment_id)}</b> / <b className="num">{eqName(c.b.equipment_id)}</b> ({c.a.start_date}→{c.a.end_date ?? '∞'} ↔ {c.b.start_date}→{c.b.end_date ?? '∞'})</div>)}
        </Notice>
      )}

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={tr('المعدات حسب المشروع', 'Equipment by project')} />
          <div className="space-y-1 p-3 text-sm">{byProject.map(([k, n]) => <div key={k} className="flex justify-between"><span>{k === 'none' ? tr('بدون مشروع', 'No project') : db.projects.find((p) => p.id === k)?.name}</span><b className="num">{n}</b></div>)}{byProject.length === 0 && <Empty title={tr('لا بيانات', 'No data')} />}</div>
        </Card>
        <Card>
          <CardHeader title={tr('المعدات حسب الموقع', 'Equipment by site')} />
          <div className="space-y-1 p-3 text-sm">{bySite.map(([k, n]) => <div key={k} className="flex justify-between"><span>{k === 'none' ? tr('بدون موقع محدد', 'No site') : db.sites.find((p) => p.id === k)?.name}</span><b className="num">{n}</b></div>)}</div>
          {db.sites.length === 0 && <div className="px-3 pb-3 text-xs text-slate-500">{tr('لم تُعرَّف مواقع بعد (تُضاف من قاعدة البيانات/الإعدادات).', 'No sites defined yet.')}</div>}
        </Card>
      </div>

      <Card>
        <CardHeader title={tr('التكليفات', 'Assignments')} />
        <DataTable columns={cols} rows={db.equipment_assignments} rowKey={(a) => a.id} exportName="assignments" title={tr('تكليفات المعدات', 'Equipment assignments')} />
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} wide title={tr('تكليف جديد', 'New assignment')} footer={<><Button variant="outline" onClick={() => setOpen(false)}>{tr('إلغاء', 'Cancel')}</Button><Button variant="brand" disabled={!f.equipment_id || !f.start_date || (conflict.length > 0 && !ack)} onClick={submit}>{tr('حفظ', 'Save')}</Button></>}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={tr('المعدة', 'Equipment')} required className="sm:col-span-2"><Select value={f.equipment_id ?? ''} onChange={(e) => setF({ ...f, equipment_id: e.target.value })}><option value="">—</option>{db.equipment.map((e) => <option key={e.id} value={e.id}>{e.np_number} — {e.description}</option>)}</Select></Field>
          <Field label={tr('السائق', 'Driver')}><Select value={f.driver_id ?? ''} onChange={(e) => setF({ ...f, driver_id: e.target.value || null })}><option value="">—</option>{db.drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</Select></Field>
          <Field label={tr('المشغل', 'Operator')}><Select value={f.operator_id ?? ''} onChange={(e) => setF({ ...f, operator_id: e.target.value || null })}><option value="">—</option>{db.operators.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</Select></Field>
          <Field label={tr('المشروع', 'Project')}><Select value={f.project_id ?? ''} onChange={(e) => setF({ ...f, project_id: e.target.value || null })}><option value="">—</option>{db.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label={tr('الموقع', 'Site')}><Select value={f.site_id ?? ''} onChange={(e) => setF({ ...f, site_id: e.target.value || null })}><option value="">—</option>{db.sites.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label={tr('بداية التكليف', 'Start date')} required><Input type="date" value={f.start_date ?? ''} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></Field>
          <Field label={tr('نهاية التكليف', 'End date')}><Input type="date" value={f.end_date ?? ''} onChange={(e) => setF({ ...f, end_date: e.target.value || null })} /></Field>
          <Field label={tr('المشرف', 'Supervisor')}><Input value={f.supervisor ?? ''} onChange={(e) => setF({ ...f, supervisor: e.target.value })} /></Field>
          <Field label={tr('الحالة', 'Status')}><Select value={f.status ?? 'active'} onChange={(e) => setF({ ...f, status: e.target.value as EquipmentAssignment['status'] })}>{['planned', 'active', 'completed', 'cancelled'].map((s) => <option key={s} value={s}>{lbl(ASSIGN_STATUS, s)}</option>)}</Select></Field>
          <Field label={tr('ملاحظات', 'Notes')} className="sm:col-span-2"><Textarea value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          {blocked && <Notice tone="yellow" className="sm:col-span-2"><AlertTriangle className="me-1 inline h-3.5 w-3.5" />{tr('تنبيه: هذه المعدة محجوبة عن التشغيل حالياً (انظر موانع الجاهزية) — التكليف لا يلغي المانع.', 'Warning: this equipment is currently blocked from operation — assigning it does not clear the block.')}</Notice>}
          {conflict.length > 0 && (
            <Notice tone="red" className="sm:col-span-2" title={tr('تعارض مع تكليف قائم', 'Conflicts with an existing assignment')}>
              {conflict.map((c) => <div key={c.other.id}>• {c.kind === 'equipment' ? tr('المعدة مكلفة بمهمة أخرى', 'Equipment already assigned') : tr('السائق/المشغل مكلف بمعدة أخرى', 'Driver/operator already on another equipment')}: <b className="num">{eqName(c.other.equipment_id)}</b> ({c.other.start_date}→{c.other.end_date ?? '∞'})</div>)}
              <label className="mt-1 flex items-center gap-2 font-bold"><input type="checkbox" className="accent-danger" checked={ack} onChange={(e) => setAck(e.target.checked)} />{tr('أُقرّ بالتعارض وأريد المتابعة', 'I acknowledge the conflict and want to proceed')}</label>
            </Notice>
          )}
        </div>
      </Modal>
      <span hidden><OpBadge status="unknown" /></span>
    </div>
  );
}

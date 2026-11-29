import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DataTable, type Col } from '../components/shared/DataTable';
import { FilterBar } from '../components/shared/FilterBar';
import { MaintenanceDialog } from '../components/shared/dialogs';
import { MaintBadge, OpBadge } from '../components/shared/badges';
import { KpiCard } from '../components/shared/Kpi';
import { Button, Card, CardHeader, Empty, PageTitle, Tabs } from '../components/ui/ui';
import type { MaintenanceRecord } from '../data/types';
import { useLang } from '../i18n';
import { MAINT_TYPE } from '../i18n/labels';
import type { EquipmentView } from '../lib/readiness';
import { useApp } from '../store/AppProvider';
import { useFilters } from '../store/FilterContext';

export default function MaintenancePage() {
  const { tr, lbl, date, num } = useLang();
  const { db, can, save } = useApp();
  const { filtered } = useFilters();
  const [tab, setTab] = useState<'status' | 'records' | 'timeline'>('status');
  const [open, setOpen] = useState(false);
  const ids = useMemo(() => new Set(filtered.map((v) => v.e.id)), [filtered]);
  const records = useMemo(() => db.maintenance_records.filter((m) => ids.has(m.equipment_id)).sort((a, b) => (b.next_date ?? b.last_date ?? '').localeCompare(a.next_date ?? a.last_date ?? '')), [db.maintenance_records, ids]);
  const c = (s: string) => filtered.filter((v) => v.maintenance.status === s).length;
  const eqName = (id: string) => db.equipment.find((e) => e.id === id)?.np_number ?? '—';

  const statusCols: Col<EquipmentView>[] = [
    { key: 'np', header: 'NP#', value: (v) => v.e.np_number, render: (v) => <Link className="num font-bold text-brand" to={`/equipment/${v.e.id}`}>{v.e.np_number}</Link> },
    { key: 'd', header: tr('الوصف', 'Description'), value: (v) => v.e.description },
    { key: 's', header: tr('حالة الصيانة', 'Maintenance status'), value: (v) => v.maintenance.status, render: (v) => <MaintBadge s={v.maintenance.status} /> },
    { key: 'l', header: tr('آخر صيانة', 'Last'), value: (v) => v.maintenance.last, render: (v) => (v.maintenance.last ? date(v.maintenance.last) : '—') },
    { key: 'n', header: tr('الصيانة القادمة', 'Next'), value: (v) => v.maintenance.next, render: (v) => (v.maintenance.next ? date(v.maintenance.next) : '—') },
    { key: 'op', header: tr('الحالة التشغيلية', 'Operational'), value: (v) => v.e.operational_status, render: (v) => <OpBadge status={v.e.operational_status} /> },
    { key: 'odo', header: tr('العداد', 'Odometer'), value: (v) => v.e.odometer, render: (v) => <span className="num">{v.e.odometer ?? '—'}</span>, hideOnMobile: true },
    { key: 'hrs', header: tr('ساعات المحرك', 'Engine hrs'), value: (v) => v.e.engine_hours, render: (v) => <span className="num">{v.e.engine_hours ?? '—'}</span>, hideOnMobile: true },
  ];
  const recCols: Col<MaintenanceRecord>[] = [
    { key: 'np', header: 'NP#', value: (m) => eqName(m.equipment_id), render: (m) => <Link className="num font-bold text-brand" to={`/equipment/${m.equipment_id}`}>{eqName(m.equipment_id)}</Link> },
    { key: 't', header: tr('النوع', 'Type'), value: (m) => lbl(MAINT_TYPE, m.maintenance_type) },
    { key: 's', header: tr('الحالة', 'Status'), value: (m) => m.status, render: (m) => <MaintBadge s={m.status} /> },
    { key: 'l', header: tr('آخر', 'Last'), value: (m) => m.last_date, render: (m) => (m.last_date ? date(m.last_date) : '—') },
    { key: 'n', header: tr('قادم', 'Next'), value: (m) => m.next_date, render: (m) => (m.next_date ? date(m.next_date) : '—') },
    { key: 'notes', header: tr('ملاحظات', 'Notes'), value: (m) => m.notes },
    { key: 'a', header: '', sortable: false, noExport: true, value: () => '', render: (m) => can('manage_maintenance') && m.status !== 'completed' && m.status !== 'cancelled' ? <Button size="sm" variant="outline" onClick={() => void save('maintenance_records', { id: m.id, status: 'completed', last_date: new Date().toISOString().slice(0, 10) }, { audit: 'maintenance_completed' })}>{tr('إكمال', 'Complete')}</Button> : null },
  ];

  return (
    <div>
      <PageTitle title={tr('الصيانة', 'Maintenance')} subtitle={tr('«لا توجد بيانات» لا تعني أن المعدة سليمة — تُعرض كحالة غير معروفة.', '"No data" does not mean the equipment is fine — it is shown as unknown.')} actions={can('manage_maintenance') && <Button variant="brand" onClick={() => setOpen(true)}><Plus className="h-4 w-4" />{tr('سجل صيانة', 'Add record')}</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard label={tr('متأخرة', 'Overdue')} value={num(c('overdue'))} tone="red" />
        <KpiCard label={tr('جارية', 'In progress')} value={num(c('in_progress'))} tone="orange" />
        <KpiCard label={tr('قريبة', 'Due soon')} value={num(c('due_soon'))} tone="yellow" />
        <KpiCard label={tr('منتظمة', 'On track')} value={num(c('ok'))} tone="green" />
        <KpiCard label={tr('بلا بيانات', 'No data')} value={num(c('unknown'))} tone="gray" />
      </div>
      <FilterBar compact show={['equipment', 'operational']} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'status', label: tr('حالة المعدات', 'Equipment status') }, { id: 'records', label: tr('السجلات', 'Records'), count: records.length }, { id: 'timeline', label: tr('الخط الزمني', 'Timeline') }]} />
      <Card className="mt-3">
        {tab === 'status' && <DataTable columns={statusCols} rows={filtered} rowKey={(v) => v.e.id} exportName="maintenance-status" title={tr('حالة الصيانة', 'Maintenance status')} />}
        {tab === 'records' && <DataTable columns={recCols} rows={records} rowKey={(m) => m.id} exportName="maintenance-records" title={tr('سجلات الصيانة', 'Maintenance records')} />}
        {tab === 'timeline' && (
          <>
            <CardHeader title={tr('الخط الزمني للصيانة', 'Maintenance timeline')} />
            {records.length === 0 ? <Empty title={tr('لا توجد سجلات', 'No records')} /> : (
              <ol className="relative mx-4 my-3 border-s-2 border-slate-200 ps-4">
                {records.map((m) => (
                  <li key={m.id} className="mb-4">
                    <span className="absolute -start-[7px] mt-1.5 h-3 w-3 rounded-full bg-teal" />
                    <div className="text-xs text-slate-500">{m.next_date ? `${tr('قادم', 'Next')}: ${date(m.next_date)}` : ''} {m.last_date ? `· ${tr('آخر', 'Last')}: ${date(m.last_date)}` : ''}</div>
                    <div className="text-sm font-bold"><Link to={`/equipment/${m.equipment_id}`} className="num text-brand">{eqName(m.equipment_id)}</Link> — {lbl(MAINT_TYPE, m.maintenance_type)} <MaintBadge s={m.status} /></div>
                    {m.notes && <div className="text-xs text-slate-500">{m.notes}</div>}
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </Card>
      {open && <MaintenanceDialog open onClose={() => setOpen(false)} />}
    </div>
  );
}

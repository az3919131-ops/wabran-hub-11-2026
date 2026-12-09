import { useMemo, useState } from 'react';
import { DataTable, type Col } from '../components/shared/DataTable';
import { Badge, Card, Input, PageTitle, Select } from '../components/ui/ui';
import type { AuditLog } from '../data/types';
import { useLang } from '../i18n';
import { useApp } from '../store/AppProvider';

export default function AuditPage() {
  const { tr, dateTime } = useLang();
  const { db } = useApp();
  const [q, setQ] = useState('');
  const [entity, setEntity] = useState('');
  const entities = [...new Set(db.audit_logs.map((a) => a.entity))].sort();
  const rows = useMemo(() => db.audit_logs.filter((a) => (!entity || a.entity === entity) && (!q || JSON.stringify(a).toLowerCase().includes(q.toLowerCase()))).sort((a, b) => b.at.localeCompare(a.at)), [db.audit_logs, q, entity]);
  const cols: Col<AuditLog>[] = [
    { key: 't', header: tr('الوقت', 'Time'), value: (a) => a.at, render: (a) => dateTime(a.at) },
    { key: 'u', header: tr('المستخدم', 'User'), value: (a) => a.user_label },
    { key: 'a', header: tr('العملية', 'Action'), value: (a) => a.action, render: (a) => <Badge tone="blue">{a.action}</Badge> },
    { key: 'e', header: tr('الكيان', 'Entity'), value: (a) => a.entity },
    { key: 'i', header: 'ID', value: (a) => a.entity_id, render: (a) => <span className="ltr text-[11px]">{a.entity_id ?? '—'}</span>, hideOnMobile: true },
    { key: 's', header: tr('المصدر', 'Source'), value: (a) => a.source, hideOnMobile: true },
    { key: 'd', header: tr('التفاصيل', 'Detail'), value: (a) => (a.detail ? JSON.stringify(a.detail).slice(0, 300) : ''), render: (a) => <span className="ltr line-clamp-2 max-w-sm text-[11px] text-slate-500">{a.detail ? JSON.stringify(a.detail) : ''}</span> },
  ];
  return (
    <div>
      <PageTitle title={tr('سجل العمليات', 'Audit Log')} subtitle={tr('سجل للإضافة فقط: لا تعديل ولا حذف. إحداثيات المواقع لا تُنسخ إليه.', 'Append-only: no edit or delete. Location coordinates are never copied into it.')} />
      <Card>
        <div className="flex flex-wrap gap-2 p-3">
          <Input className="max-w-xs" placeholder={tr('بحث…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} />
          <Select className="w-52" value={entity} onChange={(e) => setEntity(e.target.value)}><option value="">{tr('كل الكيانات', 'All entities')}</option>{entities.map((x) => <option key={x}>{x}</option>)}</Select>
        </div>
        <DataTable columns={cols} rows={rows} rowKey={(a) => a.id} exportName="audit-log" title={tr('سجل العمليات', 'Audit log')} pageSize={40} />
      </Card>
    </div>
  );
}

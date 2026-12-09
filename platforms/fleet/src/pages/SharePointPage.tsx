import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DataTable, type Col } from '../components/shared/DataTable';
import { Badge, Button, Card, CardHeader, Notice, PageTitle, useToast } from '../components/ui/ui';
import type { SharepointSyncLog } from '../data/types';
import { useLang } from '../i18n';
import { SYNC_STATUS } from '../i18n/labels';
import { api } from '../lib/api';
import { useApp } from '../store/AppProvider';

interface SpStatus { configured: boolean; missing: string[]; site_configured: boolean; lists_ready?: Record<string, boolean>; last_success_at?: string | null }

export const SP_LISTS: Array<{ list: string; table: string; ar: string }> = [
  { list: 'Equipment Master', table: 'equipment', ar: 'سجل المعدات' },
  { list: 'Drivers', table: 'drivers / operators', ar: 'السائقون' },
  { list: 'TUV Certificates', table: 'tuv_certificates', ar: 'شهادات TUV' },
  { list: 'Equipment Inspections', table: 'inspections', ar: 'الفحوصات' },
  { list: 'Maintenance Records', table: 'maintenance_records', ar: 'الصيانة' },
  { list: 'Equipment Assignments', table: 'equipment_assignments', ar: 'التكليفات' },
  { list: 'Equipment Locations', table: 'equipment_locations', ar: 'المواقع' },
  { list: 'Daily Equipment Status', table: 'daily_equipment_status', ar: 'الحالة اليومية' },
  { list: 'Pending Approvals', table: 'pending_approvals', ar: 'الاعتمادات المعلقة' },
  { list: 'Notifications History', table: 'notification_logs', ar: 'سجل التنبيهات' },
];
export const SP_LIBRARIES = ['TUV Certificates', 'Inspection Reports', 'Maintenance Reports', 'Equipment Documents', 'Driver Documents', 'Photos', 'Archived Reports'];

export default function SharePointPage() {
  const { tr, lbl, dateTime } = useLang();
  const { db, can, settings, reload } = useApp();
  const { toast } = useToast();
  const [st, setSt] = useState<SpStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => api<SpStatus>('sharepoint-status').then((r) => (r.ok ? (setSt(r.data!), setErr(null)) : setErr(r.error ?? `HTTP ${r.status}`)));
  useEffect(() => { void load(); }, []);

  const logs = [...db.sharepoint_sync_logs].sort((a, b) => b.started_at.localeCompare(a.started_at));
  const failed = logs.filter((l) => l.status === 'failed' || l.status === 'conflict');
  const cols: Col<SharepointSyncLog>[] = [
    { key: 't', header: tr('الوقت', 'Time'), value: (l) => l.started_at, render: (l) => dateTime(l.started_at) },
    { key: 'l', header: tr('القائمة', 'List'), value: (l) => l.list_name },
    { key: 'd', header: tr('الاتجاه', 'Direction'), value: (l) => l.direction, render: (l) => (l.direction === 'push' ? '↑ push' : '↓ pull') },
    { key: 'r', header: tr('السجل', 'Record'), value: (l) => l.record_id, render: (l) => <span className="ltr text-[11px]">{l.record_id ?? '—'}</span> },
    { key: 's', header: tr('الحالة', 'Status'), value: (l) => l.status, render: (l) => <Badge tone={l.status === 'success' ? 'green' : l.status === 'failed' ? 'red' : l.status === 'conflict' ? 'orange' : 'gray'}>{lbl(SYNC_STATUS, l.status)}</Badge> },
    { key: 'a', header: tr('المحاولات', 'Attempts'), value: (l) => l.attempts },
    { key: 'e', header: tr('الخطأ', 'Error'), value: (l) => l.error, render: (l) => <span className="max-w-xs text-xs text-danger">{l.error ?? ''}</span> },
  ];

  const run = async (kind: 'push' | 'pull' | 'retry') => {
    setBusy(kind);
    const r = await api<{ summary?: string }>('sharepoint-sync', { action: kind });
    setBusy(null);
    if (r.ok) { toast(r.data?.summary ?? tr('تمت المزامنة', 'Sync done')); void reload(); void load(); }
    else toast(`${tr('فشلت المزامنة', 'Sync failed')}: ${r.error}`, 'error');
  };
  const ready = !!st?.configured && settings.sharepoint_enabled;

  return (
    <div>
      <PageTitle title="SharePoint Center" subtitle={tr('Supabase = قاعدة البيانات الرئيسية؛ SharePoint = واجهة تعاون ومستودع مستندات عبر Microsoft Graph', 'Supabase = system of record; SharePoint = collaboration surface and document store via Microsoft Graph')} />
      <Notice tone={ready && st?.last_success_at ? 'green' : 'yellow'} className="mb-4" title={tr('حالة الربط', 'Connection state')}>
        {err ? <>{tr('خادم التكامل غير متاح:', 'Integration server unavailable:')} {err}. </> : null}
        {!st?.configured ? tr('الموصل مبني لكن غير مفعّل: لم تُضبط بيانات Microsoft Entra ID بعد. لا تُنفَّذ أي مزامنة ولا ندّعي أنها تعمل.', 'The connector is built but NOT active: Microsoft Entra ID credentials are not set. No sync runs and none is claimed.') : !settings.sharepoint_enabled ? tr('المفاتيح مضبوطة لكن المزامنة معطّلة من الإعدادات.', 'Credentials are set but sync is disabled in Settings.') : st.last_success_at ? `${tr('آخر مزامنة ناجحة', 'Last successful sync')}: ${dateTime(st.last_success_at)}` : tr('مفعّل لكن لم تنجح أي مزامنة بعد — لم يُختبر.', 'Enabled but no successful sync yet — untested.')}
        {st && st.missing.length > 0 && <div className="mt-1 ltr font-mono">{st.missing.join(', ')}</div>}
      </Notice>

      <div className="mb-4 flex flex-wrap gap-2">
        {can('manage_integrations') && <>
          <Button variant="primary" disabled={!ready} loading={busy === 'push'} onClick={() => run('push')}><RefreshCw className="h-4 w-4" />{tr('دفع إلى SharePoint', 'Push to SharePoint')}</Button>
          <Button variant="outline" disabled={!ready} loading={busy === 'pull'} onClick={() => run('pull')}>{tr('سحب من SharePoint', 'Pull from SharePoint')}</Button>
          <Button variant="outline" disabled={!ready || failed.length === 0} loading={busy === 'retry'} onClick={() => run('retry')}>{tr(`إعادة محاولة الفاشلة (${failed.length})`, `Retry failed (${failed.length})`)}</Button>
        </>}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={tr('قوائم SharePoint (10)', 'SharePoint lists (10)')} />
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>{tr('القائمة', 'List')}</th><th>{tr('الجدول المقابل', 'Table')}</th><th>{tr('الحالة', 'State')}</th></tr></thead>
            <tbody>{SP_LISTS.map((l) => <tr key={l.list}><td className="font-bold">{l.list}<div className="text-[10px] text-slate-400">{l.ar}</div></td><td className="ltr text-xs">{l.table}</td><td><Badge tone={st?.lists_ready?.[l.list] ? 'green' : 'gray'}>{st?.lists_ready?.[l.list] ? tr('جاهزة', 'ready') : tr('لم تُنشأ/تُفحص', 'not created/checked')}</Badge></td></tr>)}</tbody></table></div>
        </Card>
        <Card>
          <CardHeader title={tr('مكتبات المستندات (7)', 'Document libraries (7)')} />
          <ul className="grid grid-cols-1 gap-1 p-3 text-sm">{SP_LIBRARIES.map((l) => <li key={l} className="flex items-center justify-between rounded border border-slate-100 px-3 py-1.5"><span className="font-bold">{l}</span><Badge tone="gray">{tr('غير مفعّلة', 'not active')}</Badge></li>)}</ul>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title={tr('قواعد المزامنة', 'Synchronisation rules')} />
        <ul className="list-disc space-y-1 p-4 ps-8 text-sm leading-relaxed">
          <li>{tr('معرّف ثابت لكل سجل (UUID) يُخزَّن كعمود «AppId» في SharePoint — لا تُنشأ نسخ مكررة (upsert بالمعرّف).', 'Stable record id (UUID) stored as an "AppId" column in SharePoint — upsert by id, no duplicates.')}</li>
          <li>{tr('الإصدارات: عمود version؛ تُرفض الكتابة إذا كان إصدار الطرف الآخر أحدث ويُسجَّل تعارض (Conflict) ولا يُكتب فوق التحديث الأحدث بصمت.', 'Versioning: a version column; a write is refused if the other side is newer and a Conflict is logged — the newer update is never overwritten silently.')}</li>
          <li>{tr('مصدر التحديث (app/sharepoint) يُسجَّل في كل صف وفي sync logs.', 'Update source (app/sharepoint) is recorded on every row and in the sync logs.')}</li>
          <li>{tr('الأخطاء تظهر هنا، وإعادة المحاولة آمنة (idempotent) بحد أقصى للمحاولات.', 'Errors show here; retries are idempotent with a maximum attempt count.')}</li>
          <li>{tr('الصلاحيات: Sites.Selected على موقع واحد فقط (أقل صلاحية) — لا كلمات مرور Microsoft داخل التطبيق.', 'Permissions: Sites.Selected on a single site (least privilege) — no Microsoft passwords in the app.')}</li>
        </ul>
      </Card>
      <Card className="mt-4"><CardHeader title={tr('سجل المزامنة', 'Sync log')} /><DataTable columns={cols} rows={logs} rowKey={(l) => l.id} exportName="sharepoint-sync-log" title="SharePoint sync log" empty={<div className="p-6 text-center text-sm text-slate-500">{tr('لا توجد عمليات مزامنة بعد.', 'No sync operations yet.')}</div>} /></Card>
    </div>
  );
}

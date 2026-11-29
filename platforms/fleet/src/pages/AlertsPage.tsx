import { Send } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DataTable, type Col } from '../components/shared/DataTable';
import { Badge, Button, Card, CardHeader, Checkbox, Notice, PageTitle, Select, Tabs, useToast } from '../components/ui/ui';
import type { NotificationLog } from '../data/types';
import { useLang } from '../i18n';
import { ALERT_TYPE, NOTIF_STATUS, SEVERITY } from '../i18n/labels';
import type { Alert } from '../lib/alerts';
import { api } from '../lib/api';
import { isValidEmail, type FleetSettings } from '../lib/settings';
import { useApp } from '../store/AppProvider';

type Tab = 'alerts' | 'log' | 'prefs';

export default function AlertsPage() {
  const { tr, lbl, dateTime, num } = useLang();
  const { alerts, db, settings, saveSettings, can, reload } = useApp();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>('alerts');
  const [sev, setSev] = useState('');
  const [type, setType] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const shown = useMemo(() => alerts.filter((a) => (!sev || a.severity === sev) && (!type || a.type === type)), [alerts, sev, type]);
  const types = [...new Set(alerts.map((a) => a.type))];
  const np = (id?: string) => db.equipment.find((e) => e.id === id)?.np_number ?? '';

  const describe = (a: Alert): string => {
    const p = a.params;
    switch (a.type) {
      case 'tuv_expired': return tr(`انتهت شهادة TUV بتاريخ ${p.expiry} (منذ ${p.days} يوم)`, `TUV expired on ${p.expiry} (${p.days} d ago)`);
      case 'tuv_expiring': return tr(`تنتهي شهادة TUV بتاريخ ${p.expiry} (بعد ${p.days} يوم)`, `TUV expires ${p.expiry} (in ${p.days} d)`);
      case 'tuv_no_record': return tr('لا يوجد سجل/تاريخ TUV — لا تُعد شهادة سارية', 'No TUV record/date — not a valid certificate');
      case 'tuv_unverified': return tr('التاريخ المسجل لم يُتحقق منه مقابل الشهادة الأصلية', 'Recorded date not checked against the original certificate');
      case 'cert_not_attached': return tr('ملف الشهادة غير مرفق', 'Certificate file not attached');
      case 'maintenance_overdue': return tr(`صيانة متأخرة (موعدها ${p.date})`, `Maintenance overdue (due ${p.date})`);
      case 'maintenance_due': return tr(`صيانة قادمة ${p.date}`, `Maintenance due ${p.date}`);
      case 'inspection_overdue': return tr(`فحص دوري متأخر (${p.date})`, `Periodic inspection overdue (${p.date})`);
      case 'inspection_due': return tr(`فحص دوري قادم ${p.date}`, `Periodic inspection due ${p.date}`);
      case 'safety_open': return tr(`ملاحظة سلامة مفتوحة (${p.severity}): ${p.description}`, `Open safety issue (${p.severity}): ${p.description}`);
      case 'location_stale': return tr(`آخر موقع مُبلَّغ منذ ${p.hours} ساعة`, `Last reported location ${p.hours} h ago`);
      case 'daily_not_updated': return tr('لم يُحدَّث موقف المعدة اليوم', 'No status update today');
      case 'request_unanswered': return tr(`طلب (${p.purpose}) بلا رد منذ ${p.hours} ساعة`, `Request (${p.purpose}) unanswered for ${p.hours} h`);
      case 'approval_pending': return tr('اعتماد بانتظار المشرف', 'Approval awaiting a supervisor');
      case 'license_expiring': return tr(`رخصة ${p.name} (${p.expiry}) — ${p.days} يوم`, `Licence ${p.name} (${p.expiry}) — ${p.days} d`);
      case 'not_ready': return tr('حالتها تشغيلية لكن توجد موانع — راجع الجاهزية', 'Marked operable but blocked — review readiness');
      default: return a.type;
    }
  };

  const cols: Col<Alert>[] = [
    { key: 's', header: tr('الأهمية', 'Severity'), value: (a) => a.severity, render: (a) => <Badge tone={a.severity === 'critical' ? 'red' : a.severity === 'warning' ? 'orange' : 'gray'}>{lbl(SEVERITY, a.severity)}</Badge> },
    { key: 't', header: tr('النوع', 'Type'), value: (a) => lbl(ALERT_TYPE, a.type) },
    { key: 'e', header: 'NP#', value: (a) => a.np, render: (a) => (a.equipment_id ? <Link className="num font-bold text-brand" to={`/equipment/${a.equipment_id}`}>{a.np}</Link> : '—') },
    { key: 'd', header: tr('التفاصيل', 'Details'), value: (a) => describe(a) },
    { key: 'due', header: tr('تاريخ الاستحقاق', 'Due'), value: (a) => a.due, hideOnMobile: true },
  ];
  const nCols: Col<NotificationLog>[] = [
    { key: 't', header: tr('الوقت', 'Time'), value: (n) => n.sent_at ?? n.created_at, render: (n) => dateTime(n.sent_at ?? n.created_at) },
    { key: 'ty', header: tr('النوع', 'Type'), value: (n) => n.type },
    { key: 'c', header: tr('القناة', 'Channel'), value: (n) => n.channel },
    { key: 'r', header: tr('المستلم', 'Recipient'), value: (n) => n.recipient },
    { key: 's', header: tr('الحالة', 'Status'), value: (n) => n.status, render: (n) => <Badge tone={n.status === 'sent' ? 'green' : n.status === 'failed' ? 'red' : 'gray'}>{lbl(NOTIF_STATUS, n.status)}</Badge> },
    { key: 'a', header: tr('المحاولات', 'Attempts'), value: (n) => n.attempts },
    { key: 'p', header: tr('معرّف المزود', 'Provider id'), value: (n) => n.provider_message_id, render: (n) => <span className="ltr text-[11px]">{n.provider_message_id ?? '—'}</span>, hideOnMobile: true },
    { key: 'e', header: tr('الخطأ', 'Error'), value: (n) => n.error, render: (n) => <span className="text-xs text-danger">{n.error ?? ''}</span> },
  ];
  const logs = [...db.notification_logs].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
  const failed = logs.filter((l) => l.status === 'failed');

  const n = settings.notifications;
  const setN = (k: keyof FleetSettings['notifications'], v: boolean) => void saveSettings({ notifications: { ...n, [k]: v } });
  const emailOk = isValidEmail(settings.admin_alert_email) && settings.admin_alert_email_verified;

  return (
    <div>
      <PageTitle title={tr('مركز التنبيهات', 'Alerts Center')} subtitle={tr('التنبيهات تُحسب من السجلات الحالية؛ رسائل البريد/WhatsApp تُرسل من الخادم ولا يُدّعى إرسال قبل رد المزود.', 'Alerts are computed from current records; e-mail/WhatsApp go out server-side and nothing is claimed sent before the provider answers.')} />
      <Tabs<Tab> value={tab} onChange={setTab} items={[{ id: 'alerts', label: tr('التنبيهات الحالية', 'Current alerts'), count: alerts.length }, { id: 'log', label: tr('سجل الإرسال', 'Delivery log'), count: logs.length }, { id: 'prefs', label: tr('التفضيلات والاختبار', 'Preferences & test') }]} />
      <div className="mt-3">
        {tab === 'alerts' && (
          <Card>
            <div className="flex flex-wrap gap-2 p-3">
              <Select className="w-40" value={sev} onChange={(e) => setSev(e.target.value)} aria-label="severity"><option value="">{tr('كل الأهميات', 'All severities')}</option>{['critical', 'warning', 'info'].map((s) => <option key={s} value={s}>{lbl(SEVERITY, s)}</option>)}</Select>
              <Select className="w-56" value={type} onChange={(e) => setType(e.target.value)} aria-label="type"><option value="">{tr('كل الأنواع', 'All types')}</option>{types.map((t) => <option key={t} value={t}>{lbl(ALERT_TYPE, t)}</option>)}</Select>
              <Badge tone="red">{tr('حرجة', 'Critical')}: {num(alerts.filter((a) => a.severity === 'critical').length)}</Badge>
              <Badge tone="orange">{tr('تحذير', 'Warning')}: {num(alerts.filter((a) => a.severity === 'warning').length)}</Badge>
            </div>
            <DataTable columns={cols} rows={shown} rowKey={(a) => a.id} exportName="alerts" title={tr('التنبيهات', 'Alerts')} pageSize={30} empty={<div className="p-8 text-center text-sm font-bold text-success">{tr('لا توجد تنبيهات', 'No alerts')}</div>} />
          </Card>
        )}
        {tab === 'log' && (
          <Card>
            <CardHeader title={tr('سجل الإرسال والفشل', 'Delivery & failure log')} actions={can('manage_integrations') && <Button size="sm" variant="outline" disabled={failed.length === 0} loading={busy === 'retry'} onClick={async () => { setBusy('retry'); const r = await api('notifications-retry', {}); setBusy(null); if (r.ok) { toast(tr('أُعيدت المحاولة', 'Retry executed')); void reload(); } else toast(r.error ?? 'error', 'error'); }}>{tr(`إعادة محاولة الفاشلة (${failed.length})`, `Retry failed (${failed.length})`)}</Button>} />
            <DataTable columns={nCols} rows={logs} rowKey={(l) => l.id} exportName="notification-log" title={tr('سجل التنبيهات', 'Notification log')} empty={<div className="p-8 text-center text-sm text-slate-500">{tr('لم يُرسل أي تنبيه بعد.', 'Nothing has been sent yet.')}</div>} />
          </Card>
        )}
        {tab === 'prefs' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title={tr('تفضيلات التنبيه', 'Notification preferences')} />
              <div className="space-y-2 p-4">
                {!emailOk && <Notice tone="yellow">{tr('أدخل بريد الإدارة وتحقق منه في «الإعدادات» قبل تفعيل البريد.', 'Enter and verify the admin e-mail in Settings before enabling e-mail.')}</Notice>}
                <Checkbox checked={n.email_enabled && emailOk} onChange={(v) => (emailOk ? setN('email_enabled', v) : toast(tr('تحقق من البريد أولاً', 'Verify the e-mail first'), 'error'))} label={tr('تفعيل البريد الإلكتروني', 'Enable e-mail')} />
                <Checkbox checked={n.whatsapp_enabled} onChange={(v) => setN('whatsapp_enabled', v)} label={tr('تفعيل رسائل WhatsApp للسائقين', 'Enable WhatsApp driver messages')} />
                <div className="my-2 border-t border-slate-100" />
                <Checkbox checked={n.tuv_expiry} onChange={(v) => setN('tuv_expiry', v)} label={tr('تذكيرات انتهاء TUV', 'TUV expiry reminders')} />
                <Checkbox checked={n.missing_documents} onChange={(v) => setN('missing_documents', v)} label={tr('المستندات الناقصة', 'Missing documents')} />
                <Checkbox checked={n.maintenance} onChange={(v) => setN('maintenance', v)} label={tr('الصيانة والفحص والسلامة', 'Maintenance, inspection, safety')} />
                <Checkbox checked={n.driver_updates} onChange={(v) => setN('driver_updates', v)} label={tr('تحديثات السائقين', 'Driver updates')} />
                <Checkbox checked={n.daily_report} onChange={(v) => setN('daily_report', v)} label={tr('التقرير اليومي (8:00 صباحاً الرياض)', 'Daily report (08:00 Riyadh)')} />
                <Checkbox checked={n.weekly_report} onChange={(v) => setN('weekly_report', v)} label={tr('التقرير الأسبوعي (الأحد)', 'Weekly report (Sunday)')} />
                <Checkbox checked={n.monthly_report} onChange={(v) => setN('monthly_report', v)} label={tr('التقرير الشهري Excel (أول الشهر)', 'Monthly Excel report (1st of month)')} />
              </div>
            </Card>
            <Card>
              <CardHeader title={tr('اختبار الإرسال', 'Test notification')} />
              <div className="space-y-3 p-4 text-sm">
                <div>{tr('المستلم', 'Recipient')}: <b className="ltr">{settings.admin_alert_email || '—'}</b> {emailOk ? <Badge tone="green">{tr('تم التحقق', 'verified')}</Badge> : <Badge tone="orange">{tr('غير مُتحقَّق', 'not verified')}</Badge>}</div>
                <Button variant="brand" disabled={!isValidEmail(settings.admin_alert_email)} loading={busy === 'test'} onClick={async () => {
                  setBusy('test');
                  const r = await api<{ provider_message_id?: string }>('send-test-email', { to: settings.admin_alert_email });
                  setBusy(null);
                  if (r.ok) { toast(tr(`أكّد المزود الاستلام (${r.data?.provider_message_id ?? 'ok'})`, `Provider accepted it (${r.data?.provider_message_id ?? 'ok'})`)); void reload(); }
                  else toast(r.status === 404 || r.status === 0 ? tr('خدمة البريد غير متاحة هنا (تتطلب النشر على Netlify + مفتاح مزود البريد)', 'E-mail service unavailable here (needs Netlify deploy + mail provider key)') : `${tr('فشل', 'Failed')}: ${r.error}`, 'error');
                }}><Send className="h-4 w-4" />{tr('إرسال رسالة اختبار', 'Send test e-mail')}</Button>
                <p className="text-xs text-slate-500">{tr('لا تُعرض رسالة نجاح إلا بعد أن يُرجع مزود البريد معرّف رسالة فعلياً.', 'Success is only shown after the mail provider returns a real message id.')}</p>
              </div>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

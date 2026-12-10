import { useEffect, useState } from 'react';
import { Badge, Button, Card, CardHeader, Field, Input, Notice, PageTitle, Select, useToast } from '../components/ui/ui';
import { useLang } from '../i18n';
import { api } from '../lib/api';
import { DEFAULT_SETTINGS, isValidEmail, type FleetSettings } from '../lib/settings';
import { useApp } from '../store/AppProvider';

interface Health { supabase: boolean; email: { provider: string; configured: boolean; admin_email_env: boolean }; sharepoint: { configured: boolean }; whatsapp: { configured: boolean } }

export default function SettingsPage() {
  const { tr, lang, setLang } = useLang();
  const { settings, saveSettings, mode, resetLocal, user } = useApp();
  const { toast } = useToast();
  const [f, setF] = useState<FleetSettings>(settings);
  const [remind, setRemind] = useState(settings.reminder_days.join(', '));
  const [health, setHealth] = useState<Health | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(settings); setRemind(settings.reminder_days.join(', ')); }, [settings]);
  useEffect(() => { void api<Health>('health').then((r) => r.ok && setHealth(r.data!)); }, []);

  const b = f.tuv_bands;
  const bandsOk = b.orangeAbove >= 0 && b.orangeAbove < b.yellowAbove && b.yellowAbove < b.greenAbove;
  const reminders = remind.split(/[,\s،]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 0);
  const emailValid = !f.admin_alert_email || isValidEmail(f.admin_alert_email);
  const num = (k: keyof FleetSettings) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) } as FleetSettings);

  const save = async () => {
    if (!bandsOk) return toast(tr('حدود الألوان يجب أن تكون متصاعدة (30 < 60 < 90)', 'Colour bands must ascend (e.g. 30 < 60 < 90)'), 'error');
    if (!emailValid) return toast(tr('البريد غير صالح', 'Invalid e-mail'), 'error');
    if (reminders.length === 0) return toast(tr('أدخل فترات تذكير صحيحة', 'Enter valid reminder offsets'), 'error');
    setBusy(true);
    // a changed address is never trusted until confirmed again
    const emailChanged = f.admin_alert_email.trim() !== settings.admin_alert_email;
    await saveSettings({ ...f, admin_alert_email: f.admin_alert_email.trim(), admin_alert_email_verified: emailChanged ? false : f.admin_alert_email_verified, reminder_days: [...new Set(reminders)].sort((x, y) => y - x), notifications: { ...f.notifications, email_enabled: emailChanged ? false : f.notifications.email_enabled } });
    setBusy(false);
    toast(tr('تم حفظ الإعدادات', 'Settings saved'));
  };

  return (
    <div>
      <PageTitle title={tr('الإعدادات', 'Settings')} actions={<Button variant="brand" loading={busy} onClick={save}>{tr('حفظ', 'Save')}</Button>} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={tr('عداد انتهاء TUV وحدود التحذير', 'TUV countdown & warning thresholds')} subtitle={tr('أخضر: أكثر من الحد الأول · أصفر · برتقالي · أحمر: حتى الحد الأخير · أحمر داكن: منتهية', 'Green above the first limit · yellow · orange · red up to the last limit · dark red expired')} />
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
            <Field label={tr('أخضر إذا أكثر من (يوم)', 'Green above (days)')}><Input type="number" dir="ltr" value={b.greenAbove} onChange={(e) => setF({ ...f, tuv_bands: { ...b, greenAbove: Number(e.target.value) } })} /></Field>
            <Field label={tr('أصفر إذا أكثر من', 'Yellow above')}><Input type="number" dir="ltr" value={b.yellowAbove} onChange={(e) => setF({ ...f, tuv_bands: { ...b, yellowAbove: Number(e.target.value) } })} /></Field>
            <Field label={tr('برتقالي إذا أكثر من (وإلا أحمر)', 'Orange above (else red)')}><Input type="number" dir="ltr" value={b.orangeAbove} onChange={(e) => setF({ ...f, tuv_bands: { ...b, orangeAbove: Number(e.target.value) } })} /></Field>
            {!bandsOk && <Notice tone="red" className="sm:col-span-3">{tr('يجب أن يكون الأحمر < البرتقالي < الأصفر < الأخضر', 'Must satisfy red < orange < yellow < green')}</Notice>}
            <Field label={tr('«تنتهي قريباً» خلال (يوم)', '"Expiring soon" within (days)')}><Input type="number" dir="ltr" value={f.expiring_soon_days} onChange={num('expiring_soon_days')} /></Field>
            <Field label={tr('تنبيه استحقاق الفحص/الصيانة (يوم)', 'Inspection/maintenance due-soon (days)')}><Input type="number" dir="ltr" value={f.due_soon_days} onChange={num('due_soon_days')} /></Field>
            <Field label={tr('تحذير انتهاء الرخصة (يوم)', 'Licence warning (days)')}><Input type="number" dir="ltr" value={f.license_warning_days} onChange={num('license_warning_days')} /></Field>
          </div>
        </Card>
        <Card>
          <CardHeader title={tr('البريد الإلكتروني والتذكيرات', 'E-mail & reminders')} />
          <div className="space-y-3 p-4">
            <Field label="ADMIN_ALERT_EMAIL" hint={tr('يجب إدخاله والتحقق منه قبل تفعيل الإرسال. تغيير العنوان يُلغي التحقق ويوقف البريد.', 'Must be entered and verified before sending is enabled. Changing it clears verification and pauses e-mail.')}>
              <Input type="email" dir="ltr" value={f.admin_alert_email} onChange={(e) => setF({ ...f, admin_alert_email: e.target.value })} className={emailValid ? '' : 'border-danger'} />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              {settings.admin_alert_email_verified && settings.admin_alert_email === f.admin_alert_email.trim() ? <Badge tone="green">{tr('تم التحقق', 'Verified')}</Badge> : <Badge tone="orange">{tr('غير مُتحقَّق', 'Not verified')}</Badge>}
              <Button size="sm" variant="outline" disabled={!isValidEmail(f.admin_alert_email) || f.admin_alert_email.trim() !== settings.admin_alert_email} onClick={async () => {
                const r = await api('send-test-email', { to: settings.admin_alert_email });
                toast(r.ok ? tr('أُرسلت رسالة الاختبار — تحقق من صندوق الوارد ثم أكّد', 'Test sent — check the inbox, then confirm') : `${tr('فشل', 'Failed')}: ${r.error}`, r.ok ? 'success' : 'error');
              }}>{tr('1) إرسال رسالة تحقق', '1) Send verification e-mail')}</Button>
              <Button size="sm" variant="success" disabled={!isValidEmail(f.admin_alert_email) || f.admin_alert_email.trim() !== settings.admin_alert_email || settings.admin_alert_email_verified} onClick={async () => { await saveSettings({ admin_alert_email_verified: true }); toast(tr('تم تأكيد البريد', 'E-mail confirmed')); }}>{tr('2) وصلتني الرسالة — تأكيد', '2) I received it — confirm')}</Button>
            </div>
            <Field label={tr('فترات التذكير قبل انتهاء TUV (أيام، مفصولة بفاصلة)', 'TUV reminder offsets (days, comma-separated)')}><Input dir="ltr" value={remind} onChange={(e) => setRemind(e.target.value)} placeholder="90, 60, 30, 15, 7, 1, 0" /></Field>
            <p className="text-[11px] text-slate-500">{tr('المواعيد بتوقيت الرياض: يومي 8:00 صباحاً، أسبوعي الأحد، شهري أول الشهر. لا تعتمد على المتصفح.', 'Times are Asia/Riyadh: daily 08:00, weekly Sunday, monthly on the 1st. Not browser-dependent.')}</p>
          </div>
        </Card>
        <Card>
          <CardHeader title={tr('الموقع والخصوصية (PDPL)', 'Location & privacy (PDPL)')} />
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
            <Field label={tr('الموقع «محدَّث حديثاً» خلال (ساعة)', 'Location "recent" within (hours)')}><Input type="number" dir="ltr" value={f.location_recent_hours} onChange={num('location_recent_hours')} /></Field>
            <Field label={tr('متابعة الطلبات بلا رد بعد (ساعة)', 'Follow up unanswered requests after (h)')}><Input type="number" dir="ltr" value={f.unanswered_request_hours} onChange={num('unanswered_request_hours')} /></Field>
            <Field label={tr('الاحتفاظ ببيانات المواقع (يوم)', 'Location retention (days)')} hint={tr('يُحذف تلقائياً بعدها', 'purged automatically afterwards')}><Input type="number" dir="ltr" min={1} value={f.location_retention_days} onChange={num('location_retention_days')} /></Field>
            <Field label={tr('الاحتفاظ بمحتوى رسائل WhatsApp (يوم)', 'WhatsApp message retention (days)')}><Input type="number" dir="ltr" min={1} value={f.message_retention_days} onChange={num('message_retention_days')} /></Field>
            <Field label={tr('إصدار سياسة الخصوصية', 'Privacy policy version')}><Input dir="ltr" value={f.policy_version} onChange={(e) => setF({ ...f, policy_version: e.target.value })} /></Field>
            <Field label={tr('مزامنة SharePoint', 'SharePoint sync')}><Select value={f.sharepoint_enabled ? 'on' : 'off'} onChange={(e) => setF({ ...f, sharepoint_enabled: e.target.value === 'on' })}><option value="off">{tr('معطّلة', 'Disabled')}</option><option value="on">{tr('مفعّلة (تتطلب مفاتيح Microsoft)', 'Enabled (needs Microsoft keys)')}</option></Select></Field>
          </div>
        </Card>
        <Card>
          <CardHeader title={tr('البيئة والتكاملات', 'Environment & integrations')} />
          <div className="space-y-2 p-4 text-sm">
            <div className="flex items-center justify-between"><span>{tr('قاعدة البيانات', 'Database')}</span><Badge tone={mode === 'supabase' ? 'green' : 'orange'}>{mode === 'supabase' ? 'Supabase PostgreSQL' : tr('محلي (هذا المتصفح)', 'Local (this browser)')}</Badge></div>
            {([
              ['email', tr('خدمة البريد', 'E-mail provider'), health ? (health.email.configured ? health.email.provider : null) : undefined, 'EMAIL_PROVIDER + EMAIL_PROVIDER_API_KEY + EMAIL_FROM (Resend) — أو MICROSOFT_TENANT_ID / CLIENT_ID / CLIENT_SECRET + GRAPH_MAIL_SENDER'],
              ['whatsapp', 'WhatsApp Cloud API', health ? (health.whatsapp.configured && health.supabase ? tr('مهيأ (لم يُختبر)', 'configured (untested)') : null) : undefined, 'WHATSAPP_ACCESS_TOKEN + WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_VERIFY_TOKEN + META_APP_SECRET + قاعدة مشتركة (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) لتسجيل الردود والمواقع'],
              ['sharepoint', 'SharePoint (Microsoft Graph)', health ? (health.sharepoint.configured && health.supabase ? tr('مهيأ (لم يُختبر)', 'configured (untested)') : null) : undefined, 'MICROSOFT_TENANT_ID + MICROSOFT_CLIENT_ID + MICROSOFT_CLIENT_SECRET (صلاحية Sites.Selected على موقع واحد) + SHAREPOINT_SITE_ID + قاعدة مشتركة'],
            ] as const).map(([k, label, state, needs]) => (
              <div key={k} data-integration={k} className="rounded-lg border border-slate-100 p-2">
                <div className="flex items-center justify-between"><span>{label}</span><Badge tone={state ? 'green' : 'gray'}>{state === undefined ? tr('الخادم غير متاح', 'server unavailable') : state ?? tr('غير مهيأ', 'not configured')}</Badge></div>
                {!state && <div className="mt-1 text-[11px] leading-5 text-slate-500">{tr('المطلوب (متغيرات خادم Netlify، لا تُكتب في الواجهة):', 'Needed (Netlify server variables, never in the browser):')} <span dir="ltr" className="break-words">{needs}</span></div>}
              </div>
            ))}
            <div className="text-[11px] text-slate-500">{tr('لا توجد واجهة برمجية من TÜV AUSTRIA؛ التحقق من الشهادة يدوي مع الجهة المصدرة.', 'There is no TÜV AUSTRIA API; certificate verification is manual with the issuer.')}</div>
            <div className="flex items-center justify-between"><span>{tr('اللغة', 'Language')}</span><Select className="w-32" value={lang} onChange={(e) => setLang(e.target.value as 'ar' | 'en')}><option value="ar">العربية</option><option value="en">English</option></Select></div>
            <div className="flex items-center justify-between"><span>{tr('المستخدم', 'User')}</span><span className="ltr text-xs">{user?.email}</span></div>
            {mode === 'local' && <div className="border-t border-slate-100 pt-3"><Button variant="danger" size="sm" onClick={async () => { if (confirm(tr('سيُمسح كل ما في هذا المتصفح ويُعاد البيانات الأولية من ملف TUV AUSTRIA. متابعة؟', 'This wipes everything in this browser and restores the initial TUV AUSTRIA data. Continue?'))) { await resetLocal(); toast(tr('أُعيدت البيانات الأولية', 'Initial data restored')); } }}>{tr('إعادة ضبط قاعدة البيانات المحلية', 'Reset local database')}</Button></div>}
            <Button variant="ghost" size="sm" onClick={() => setF(DEFAULT_SETTINGS)}>{tr('استعادة القيم الافتراضية (دون حفظ)', 'Load defaults (not saved)')}</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

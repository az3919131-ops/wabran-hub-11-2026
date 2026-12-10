import { MapPin, ShieldCheck, ShieldOff } from 'lucide-react';
import { useState } from 'react';
import { AvailabilityBadge, OpBadge } from '../components/shared/badges';
import { Button, Card, CardHeader, Notice, PageTitle, Select, useToast } from '../components/ui/ui';
import { useLang } from '../i18n';
import { OP_STATUS } from '../i18n/labels';
import { STATUS_OPTIONS } from '../lib/whatsapp';
import { useApp } from '../store/AppProvider';
import { EquipmentDocBoxes } from '../components/shared/DocBox';

export default function MyEquipmentPage() {
  const { tr, lang, dateTime } = useLang();
  const { user, views, db, save, setEquipmentStatus, settings, audit } = useApp();
  const { toast } = useToast();
  const [localDriver, setLocalDriver] = useState('');
  const driverId = user?.driver_id ?? localDriver;
  const driver = db.drivers.find((d) => d.id === driverId);
  const mine = views.filter((v) => v.e.assigned_driver_id === driverId);
  const perm = db.location_permissions.filter((p) => p.driver_id === driverId).sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0];
  const consented = !!perm && perm.granted && !perm.revoked_at;

  if (!driverId) {
    return (
      <div>
        <PageTitle title={tr('معداتي', 'My equipment')} />
        <Notice tone="yellow" title={tr('الحساب غير مرتبط بسائق', 'Account not linked to a driver')}>{tr('اطلب من المدير ربط حسابك بسجل السائق.', 'Ask an administrator to link your account to a driver record.')}</Notice>
        {db.drivers.length > 0 && <Card className="mt-3 p-4"><div className="mb-1 text-xs font-bold">{tr('(وضع تدريب) اختر سائقاً', '(training) choose a driver')}</div><Select value={localDriver} onChange={(e) => setLocalDriver(e.target.value)}><option value="">—</option>{db.drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</Select></Card>}
      </div>
    );
  }

  const grant = async (granted: boolean) => {
    if (granted) await save('location_permissions', { driver_id: driverId, granted: true, purpose: 'تحديث موقع المعدة المسندة لأغراض إدارة الأسطول', scope: 'during_shift', channel: 'web', policy_version: settings.policy_version, retention_days: settings.location_retention_days, visible_to: ['admin', 'logistics_manager', 'fleet_supervisor'], granted_at: new Date().toISOString(), revoked_at: null });
    else if (perm) await save('location_permissions', { id: perm.id, granted: false, revoked_at: new Date().toISOString() });
    await audit(granted ? 'consent_granted' : 'consent_withdrawn', 'drivers', driverId, { channel: 'web' });
    toast(granted ? tr('تم تسجيل موافقتك', 'Consent recorded') : tr('تم سحب موافقتك — لن يُستخدم أي موقع', 'Consent withdrawn — no location will be used'));
  };

  const share = (equipmentId: string) => {
    if (!consented || !perm) return toast(tr('وافق على مشاركة الموقع أولاً', 'Give consent first'), 'error');
    if (!navigator.geolocation) return toast(tr('المتصفح لا يدعم تحديد الموقع', 'Geolocation not supported'), 'error');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        await save('equipment_locations', { equipment_id: equipmentId, driver_id: driverId, latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy_m: pos.coords.accuracy, source: 'driver_web_checkin', reported_at: new Date().toISOString(), permission_id: perm.id, expires_at: new Date(Date.now() + perm.retention_days * 86_400_000).toISOString() });
        await save('equipment', { id: equipmentId, last_activity_at: new Date().toISOString() });
        toast(tr('تم إرسال موقعك مرة واحدة', 'Your location was sent once'));
      },
      (e) => toast(`${tr('تعذر الحصول على الموقع', 'Could not get location')}: ${e.message}`, 'error'),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  return (
    <div>
      <PageTitle title={tr('معداتي', 'My equipment')} subtitle={driver?.full_name} />
      <Card className="mb-4">
        <CardHeader title={tr('موافقة مشاركة الموقع', 'Location-sharing consent')} />
        <div className="space-y-3 p-4 text-sm">
          <Notice title={tr('ماذا ستوافق عليه؟', 'What you are agreeing to')}>
            <ul className="mt-1 list-disc space-y-0.5 ps-5">
              <li>{tr('الغرض: تحديث موقع المعدة المسندة إليك لإدارة الأسطول.', 'Purpose: update the position of your assigned equipment for fleet management.')}</li>
              <li>{tr('لا يوجد تتبع مستمر: يُرسل موقعك فقط عندما تضغط «إرسال موقعي».', 'No continuous tracking: your location is only sent when you press "Send my location".')}</li>
              <li>{tr(`الاحتفاظ: ${settings.location_retention_days} يوماً ثم يُحذف تلقائياً.`, `Retention: ${settings.location_retention_days} days, then deleted automatically.`)}</li>
              <li>{tr('يطلع عليه: مدير النظام ومدير اللوجستيات ومشرف الأسطول فقط.', 'Visible to: admin, logistics manager and fleet supervisor only.')}</li>
              <li>{tr('يمكنك سحب الموافقة في أي وقت.', 'You can withdraw consent at any time.')}</li>
            </ul>
          </Notice>
          {consented ? <div className="flex flex-wrap items-center gap-2"><span className="font-bold text-success">{tr('موافقتك سارية', 'Consent active')} ({perm?.granted_at ? dateTime(perm.granted_at) : ''})</span><Button variant="danger" size="sm" onClick={() => void grant(false)}><ShieldOff className="h-4 w-4" />{tr('سحب الموافقة', 'Withdraw consent')}</Button></div> : <Button variant="success" onClick={() => void grant(true)}><ShieldCheck className="h-4 w-4" />{tr('أوافق على مشاركة موقعي بالشروط أعلاه', 'I agree to share my location on the terms above')}</Button>}
        </div>
      </Card>

      {mine.length === 0 && <Notice>{tr('لا توجد معدات مسندة إليك حالياً.', 'No equipment is assigned to you right now.')}</Notice>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {mine.map((v) => (
          <Card key={v.e.id}>
            <CardHeader title={<span><span className="num">{v.e.np_number}</span> — {v.e.description}</span>} subtitle={<span className="flex gap-1"><OpBadge status={v.e.operational_status} /><AvailabilityBadge a={v.availability} /></span>} />
            <div className="space-y-3 p-4">
              <EquipmentDocBoxes view={v} compact />
              <div className="text-xs font-bold text-slate-500">{tr('حدّث حالة المعدة', 'Report equipment status')}</div>
              <div className="grid grid-cols-2 gap-2">
                {STATUS_OPTIONS.map((o) => (
                  <Button key={o.status} variant="outline" onClick={async () => {
                    const r = await setEquipmentStatus(v.e.id, o.status, { source: 'driver_web' });
                    if (r.ok && r.pending) toast(tr('أُرسل لاعتماد المشرف', 'Sent for supervisor approval'), 'info');
                    else if (r.ok) toast(tr('تم تحديث الحالة', 'Status updated'));
                    else toast(tr('لا يمكن تغيير الحالة الآن — تواصل مع المشرف', 'Cannot change status now — contact your supervisor'), 'error');
                  }}>{lang === 'ar' ? o.ar : o.en}</Button>
                ))}
              </div>
              <Button variant="brand" className="w-full" disabled={!consented} onClick={() => share(v.e.id)}><MapPin className="h-4 w-4" />{tr('إرسال موقعي (مرة واحدة)', 'Send my location (once)')}</Button>
              {!consented && <p className="text-[11px] text-slate-500">{tr('يتطلب موافقتك أعلاه.', 'Requires your consent above.')}</p>}
              <div className="text-[11px] text-slate-400">{OP_STATUS[v.e.operational_status][lang]}</div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

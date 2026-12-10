import { MessageCircle } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { OP_STATUS, VERIFICATION, DOC_TYPE, MAINT_TYPE, MAINT_STATUS } from '../../i18n/labels';
import { useLang } from '../../i18n';
import { api } from '../../lib/api';
import { uid } from '../../lib/id';
import { parseExpiryText } from '../../lib/tuv';
import { OPERATIONAL_STATUSES, VERIFICATION_STATUSES, type EquipmentDocument, type OperationalStatus, type VerificationStatus } from '../../data/types';
import { READINESS_FLAG } from '../../i18n/labels';
import { useApp } from '../../store/AppProvider';
import { Button, Field, Input, Modal, Notice, Select, Textarea, useToast } from '../ui/ui';

/* ---------------------------------------------------------------- certificate (add / renew / upload file) */
export function CertificateDialog({ equipmentId, open, onClose }: { equipmentId: string; open: boolean; onClose: () => void }) {
  const { tr } = useLang();
  const { db, save, upload, user } = useApp();
  const { toast } = useToast();
  const [f, setF] = useState({ number: '', agency: 'TÜV AUSTRIA', inspDate: '', expiry: '', next: '', result: '', ver: 'not_independently_verified' as VerificationStatus, ref: '' });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const eq = db.equipment.find((e) => e.id === equipmentId);

  const submit = async () => {
    setErr(null);
    if (!f.expiry && !file) return setErr(tr('أدخل تاريخ الانتهاء أو أرفق ملف الشهادة', 'Enter an expiry date or attach the certificate file'));
    if (f.expiry && !parseExpiryText(f.expiry).date) return setErr(tr('تاريخ غير صالح', 'Invalid date'));
    if (file && !/^(application\/pdf|image\/(jpeg|png))$/.test(file.type)) return setErr(tr('الملفات المسموحة: PDF / JPG / PNG', 'Allowed files: PDF / JPG / PNG'));
    if (file && file.size > 10 * 1024 * 1024) return setErr(tr('الحد الأقصى 10 MB', 'Max 10 MB'));
    setBusy(true);
    try {
      let docId: string | null = null;
      if (file) {
        const path = `${equipmentId}/${uid()}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
        const up = await upload(path, file);
        const doc = await save('equipment_documents', { id: uid(), equipment_id: equipmentId, doc_type: 'tuv_certificate', file_name: file.name, mime_type: file.type, size_bytes: file.size, ...up, uploaded_by: user?.email ?? null, uploaded_at: new Date().toISOString(), expiry_date: f.expiry || null, verification_result: f.ver, verification_ref: f.ref || null } as Partial<EquipmentDocument>);
        docId = doc.id;
      }
      for (const c of db.tuv_certificates.filter((x) => x.equipment_id === equipmentId && x.is_current)) await save('tuv_certificates', { id: c.id, is_current: false });
      const p = f.expiry ? parseExpiryText(f.expiry) : { date: null, quality: 'missing_date' as const };
      await save('tuv_certificates', {
        id: uid(), equipment_id: equipmentId, certificate_number: f.number || null, inspection_agency: f.agency || null, inspection_date: f.inspDate || null, parsed_expiry_date: p.date, original_expiry_text: f.expiry || null,
        data_quality_status: p.quality, verification_status: f.ver, verification_ref: f.ref || null, verified_by: f.ver === 'verified_by_reviewer' ? (user?.email ?? null) : null, verified_at: f.ver === 'verified_by_reviewer' ? new Date().toISOString() : null,
        inspection_result: (f.result || null) as 'pass' | 'fail' | 'conditional' | null, next_inspection_date: f.next || null, document_id: docId, is_current: true, source_file: file ? file.name : 'manual entry',
      });
      toast(tr('تم حفظ الشهادة', 'Certificate saved'));
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} wide title={tr(`شهادة TUV — ${eq?.np_number ?? ''}`, `TUV certificate — ${eq?.np_number ?? ''}`)} footer={<><Button variant="outline" onClick={onClose}>{tr('إلغاء', 'Cancel')}</Button><Button variant="brand" loading={busy} onClick={submit}>{tr('حفظ', 'Save')}</Button></>}>
      <div className="space-y-3">
        {err && <Notice tone="red">{err}</Notice>}
        <Notice>{tr('التحقق من الشهادة منفصل عن تاريخ الانتهاء. ما لم يؤكدها مراجع معتمد بمرجع تحقق تبقى «لم يتم التحقق مستقلاً». لا يوجد ربط مباشر مع TÜV AUSTRIA.', 'Verification is separate from the expiry date. Unless an authorised reviewer confirms it with a reference, it stays "Not independently verified". There is no direct link to TÜV AUSTRIA.')}</Notice>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={tr('رقم الشهادة', 'Certificate no.')}><Input dir="ltr" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></Field>
          <Field label={tr('جهة الفحص', 'Inspection agency')}><Input value={f.agency} onChange={(e) => setF({ ...f, agency: e.target.value })} /></Field>
          <Field label={tr('تاريخ الفحص', 'Inspection date')}><Input type="date" value={f.inspDate} onChange={(e) => setF({ ...f, inspDate: e.target.value })} /></Field>
          <Field label={tr('تاريخ انتهاء الشهادة', 'Certificate expiry')}><Input type="date" value={f.expiry} onChange={(e) => setF({ ...f, expiry: e.target.value })} /></Field>
          <Field label={tr('الفحص القادم', 'Next inspection')}><Input type="date" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
          <Field label={tr('نتيجة الفحص', 'Inspection result')}>
            <Select value={f.result} onChange={(e) => setF({ ...f, result: e.target.value })}><option value="">—</option><option value="pass">{tr('ناجح', 'Pass')}</option><option value="conditional">{tr('مشروط', 'Conditional')}</option><option value="fail">{tr('غير ناجح', 'Fail')}</option></Select>
          </Field>
          <Field label={tr('ملف الشهادة (PDF / JPG / PNG)', 'Certificate file (PDF / JPG / PNG)')} className="sm:col-span-2"><input type="file" accept="application/pdf,image/jpeg,image/png" className="field h-auto py-1.5" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <Field label={tr('نتيجة التحقق', 'Verification result')}>
            <Select value={f.ver} onChange={(e) => setF({ ...f, ver: e.target.value as VerificationStatus })}>
              {VERIFICATION_STATUSES.map((v) => <option key={v} value={v}>{VERIFICATION[v].ar} / {VERIFICATION[v].en}</option>)}
            </Select>
          </Field>
          <Field label={tr('مرجع التحقق (إن وُجد)', 'Verification reference (if any)')}><Input dir="ltr" value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></Field>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- verification decision on the current certificate */
export function VerifyDialog({ certId, open, onClose }: { certId: string; open: boolean; onClose: () => void }) {
  const { tr, lang } = useLang();
  const { db, save, user, audit } = useApp();
  const { toast } = useToast();
  const cert = db.tuv_certificates.find((c) => c.id === certId);
  const [status, setStatus] = useState<VerificationStatus>('verified_by_reviewer');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  if (!cert) return null;
  return (
    <Modal open={open} onClose={onClose} title={tr('قرار التحقق من الشهادة', 'Certificate verification decision')} footer={<><Button variant="outline" onClick={onClose}>{tr('إلغاء', 'Cancel')}</Button><Button variant="brand" loading={busy} disabled={status === 'verified_by_reviewer' && !ref.trim()} onClick={async () => {
      setBusy(true);
      await save('tuv_certificates', { id: cert.id, verification_status: status, verification_ref: ref || null, verified_by: status === 'verified_by_reviewer' ? (user?.email ?? null) : null, verified_at: status === 'verified_by_reviewer' ? new Date().toISOString() : null }, { audit: 'verification_decision' });
      await audit('certificate_verification', 'tuv_certificates', cert.id, { status, ref });
      setBusy(false); toast(tr('تم تسجيل القرار', 'Decision recorded')); onClose();
    }}>{tr('حفظ', 'Save')}</Button></>}>
      <div className="space-y-3">
        <Notice tone="yellow">{tr('اختر «تم التحقق» فقط بعد مطابقة الشهادة الأصلية أو التحقق من الجهة المصدرة عبر وسيلة رسمية مصرح بها، وسجّل مرجع التحقق.', 'Choose "Verified" only after matching the original certificate or confirming with the issuer through an official, authorised channel — and record the reference.')}</Notice>
        <Field label={tr('النتيجة', 'Result')}>
          <Select value={status} onChange={(e) => setStatus(e.target.value as VerificationStatus)}>
            {VERIFICATION_STATUSES.map((v) => <option key={v} value={v}>{VERIFICATION[v][lang]}</option>)}
          </Select>
        </Field>
        <Field label={tr('مرجع التحقق', 'Verification reference')} required={status === 'verified_by_reviewer'}><Input dir="ltr" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- manual location (equipment position entered by an authorised user) */
export function LocationDialog({ equipmentId, open, onClose }: { equipmentId: string; open: boolean; onClose: () => void }) {
  const { tr } = useLang();
  const { save, db, audit } = useApp();
  const { toast } = useToast();
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [place, setPlace] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const eq = db.equipment.find((e) => e.id === equipmentId);
  const submit = async () => {
    const la = Number(lat);
    const lo = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180 || lat === '' || lng === '') return setErr(tr('إحداثيات غير صالحة', 'Invalid coordinates'));
    const days = 90;
    await save('equipment_locations', { equipment_id: equipmentId, driver_id: null, latitude: la, longitude: lo, source: 'manual', reported_at: new Date().toISOString(), place_text: place || null, expires_at: new Date(Date.now() + days * 86_400_000).toISOString() });
    await save('equipment', { id: equipmentId, last_activity_at: new Date().toISOString() });
    await audit('location_manual_update', 'equipment', equipmentId, { place });
    toast(tr('تم تحديث الموقع', 'Location updated'));
    setLat(''); setLng(''); setPlace(''); onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title={tr(`تحديث موقع المعدة ${eq?.np_number ?? ''} يدوياً`, `Manual location update — ${eq?.np_number ?? ''}`)} footer={<><Button variant="outline" onClick={onClose}>{tr('إلغاء', 'Cancel')}</Button><Button variant="brand" onClick={submit}>{tr('حفظ الموقع', 'Save location')}</Button></>}>
      <div className="space-y-3">
        {err && <Notice tone="red">{err}</Notice>}
        <Notice>{tr('يُسجَّل كـ «تحديث يدوي» مع الوقت والمستخدم. لا يُعرض كموقع مباشر. يُحذف تلقائياً بعد مدة الاحتفاظ.', 'Recorded as a "manual update" with time and user. Never shown as live. Deleted automatically after the retention period.')}</Notice>
        <div className="grid grid-cols-2 gap-3">
          <Field label={tr('خط العرض', 'Latitude')}><Input dir="ltr" inputMode="decimal" placeholder="17.4917" value={lat} onChange={(e) => setLat(e.target.value)} /></Field>
          <Field label={tr('خط الطول', 'Longitude')}><Input dir="ltr" inputMode="decimal" placeholder="44.1322" value={lng} onChange={(e) => setLng(e.target.value)} /></Field>
        </div>
        <Field label={tr('وصف المكان', 'Place description')}><Input value={place} onChange={(e) => setPlace(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- maintenance record */
export function MaintenanceDialog({ equipmentId, open, onClose }: { equipmentId?: string; open: boolean; onClose: () => void }) {
  const { tr, lang } = useLang();
  const { db, save } = useApp();
  const { toast } = useToast();
  const [f, setF] = useState({ equipment_id: equipmentId ?? '', maintenance_type: 'preventive', status: 'scheduled', last_date: '', next_date: '', odometer: '', engine_hours: '', notes: '' });
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal open={open} onClose={onClose} title={tr('سجل صيانة', 'Maintenance record')} footer={<><Button variant="outline" onClick={onClose}>{tr('إلغاء', 'Cancel')}</Button><Button variant="brand" onClick={async () => {
      if (!f.equipment_id) return setErr(tr('اختر المعدة', 'Select equipment'));
      if (!f.last_date && !f.next_date) return setErr(tr('أدخل تاريخ آخر أو قادم', 'Enter a last or next date'));
      await save('maintenance_records', { equipment_id: f.equipment_id, maintenance_type: f.maintenance_type as never, status: f.status as never, last_date: f.last_date || null, next_date: f.next_date || null, odometer: f.odometer === '' ? null : Number(f.odometer), engine_hours: f.engine_hours === '' ? null : Number(f.engine_hours), notes: f.notes || null });
      toast(tr('تم الحفظ', 'Saved')); onClose();
    }}>{tr('حفظ', 'Save')}</Button></>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {err && <Notice tone="red" className="sm:col-span-2">{err}</Notice>}
        {!equipmentId && <Field label={tr('المعدة', 'Equipment')} className="sm:col-span-2"><Select value={f.equipment_id} onChange={(e) => setF({ ...f, equipment_id: e.target.value })}><option value="">—</option>{db.equipment.map((e) => <option key={e.id} value={e.id}>{e.np_number} — {e.description}</option>)}</Select></Field>}
        <Field label={tr('النوع', 'Type')}><Select value={f.maintenance_type} onChange={(e) => setF({ ...f, maintenance_type: e.target.value })}>{Object.keys(MAINT_TYPE).map((k) => <option key={k} value={k}>{MAINT_TYPE[k][lang]}</option>)}</Select></Field>
        <Field label={tr('الحالة', 'Status')}><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{['scheduled', 'in_progress', 'completed', 'overdue', 'cancelled'].map((k) => <option key={k} value={k}>{MAINT_STATUS[k][lang]}</option>)}</Select></Field>
        <Field label={tr('آخر صيانة', 'Last maintenance')}><Input type="date" value={f.last_date} onChange={(e) => setF({ ...f, last_date: e.target.value })} /></Field>
        <Field label={tr('الصيانة القادمة', 'Next maintenance')}><Input type="date" value={f.next_date} onChange={(e) => setF({ ...f, next_date: e.target.value })} /></Field>
        <Field label={tr('العداد', 'Odometer')}><Input type="number" min={0} value={f.odometer} onChange={(e) => setF({ ...f, odometer: e.target.value })} dir="ltr" /></Field>
        <Field label={tr('ساعات المحرك', 'Engine hours')}><Input type="number" min={0} value={f.engine_hours} onChange={(e) => setF({ ...f, engine_hours: e.target.value })} dir="ltr" /></Field>
        <Field label={tr('ملاحظات', 'Notes')} className="sm:col-span-2"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- documents */
export function DocumentDialog({ equipmentId, open, onClose, defaultType = 'registration' }: { equipmentId: string; open: boolean; onClose: () => void; defaultType?: EquipmentDocument['doc_type'] }) {
  const { tr, lang } = useLang();
  const { save, upload, user } = useApp();
  const { toast } = useToast();
  const [type, setType] = useState<EquipmentDocument['doc_type']>(defaultType);
  const [expiry, setExpiry] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={tr('رفع مستند', 'Upload document')} footer={<><Button variant="outline" onClick={onClose}>{tr('إلغاء', 'Cancel')}</Button><Button variant="brand" loading={busy} onClick={async () => {
      if (!file) return setErr(tr('اختر ملفاً', 'Choose a file'));
      if (!/^(application\/pdf|image\/(jpeg|png))$/.test(file.type)) return setErr(tr('الملفات المسموحة: PDF / JPG / PNG', 'Allowed: PDF / JPG / PNG'));
      if (file.size > 10 * 1024 * 1024) return setErr(tr('الحد الأقصى 10 MB', 'Max 10 MB'));
      setBusy(true);
      try {
        const path = `${equipmentId}/${uid()}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
        const up = await upload(path, file);
        await save('equipment_documents', { equipment_id: equipmentId, doc_type: type, file_name: file.name, mime_type: file.type, size_bytes: file.size, ...up, uploaded_by: user?.email ?? null, uploaded_at: new Date().toISOString(), expiry_date: expiry || null });
        toast(tr('تم رفع المستند', 'Document uploaded')); setFile(null); onClose();
      } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
    }}>{tr('رفع', 'Upload')}</Button></>}>
      <div className="space-y-3">
        {err && <Notice tone="red">{err}</Notice>}
        <Field label={tr('نوع المستند', 'Document type')}><Select value={type} onChange={(e) => setType(e.target.value as EquipmentDocument['doc_type'])}>{Object.keys(DOC_TYPE).map((k) => <option key={k} value={k}>{DOC_TYPE[k][lang]}</option>)}</Select></Field>
        <Field label={tr('تاريخ الانتهاء (إن وجد)', 'Expiry date (if any)')}><Input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
        <Field label={tr('الملف', 'File')}><input type="file" accept="application/pdf,image/jpeg,image/png" className="field h-auto py-1.5" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- status change under the readiness rules */
export function StatusChanger({ equipmentId, compact }: { equipmentId: string; compact?: boolean }) {
  const { tr, lang, lbl } = useLang();
  const { db, setEquipmentStatus, can } = useApp();
  const { toast } = useToast();
  const eq = db.equipment.find((e) => e.id === equipmentId);
  const [to, setTo] = useState<OperationalStatus>('available');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [msg, setMsg] = useState<ReactNode>(null);
  const [needReason, setNeedReason] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!eq || !can('update_status')) return null;
  const go = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await setEquipmentStatus(equipmentId, to, { reason: reason || undefined, evidence: evidence || undefined });
      if (!r.ok && 'blocked' in r) setMsg(<Notice tone="red" title={tr('التحويل ممنوع', 'Change blocked')}>{r.blocked.map((c) => <div key={c}>• {lbl(READINESS_FLAG, c)}</div>)}</Notice>);
      else if (!r.ok && 'needsReason' in r) {
        setNeedReason(true);
        setMsg(<Notice tone="yellow" title={tr('مراجعة مطلوبة وفق سياسة الشركة', 'Review required under company policy')}>{r.reasons.map((c) => <div key={c}>• {lbl(READINESS_FLAG, c)}</div>)}<div className="mt-1 font-bold">{tr('سجّل قرار المراجعة: السبب والدليل (رقم مرجع، مستند، أو وصف الدليل) ثم أعد الضغط. يُحفظ القرار باسمك ووقته.', 'Record the review decision: reason and evidence (reference, document or description), then apply again. It is stored with your name and time.')}</div></Notice>);
      } else if (r.ok && r.pending) { toast(tr('أُرسل الطلب لاعتماد المشرف', 'Sent for supervisor approval'), 'info'); setReason(''); setNeedReason(false); }
      else { toast(tr('تم تحديث الحالة', 'Status updated')); setReason(''); setEvidence(''); setNeedReason(false); }
    } catch (e) { setMsg(<Notice tone="red">{e instanceof Error ? e.message : String(e)}</Notice>); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2">
      <div className={compact ? 'flex flex-wrap gap-2' : 'grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]'}>
        <Select value={to} onChange={(e) => { setTo(e.target.value as OperationalStatus); setNeedReason(false); setMsg(null); }} aria-label="new status">
          {OPERATIONAL_STATUSES.filter((s) => s !== 'unknown').map((s) => <option key={s} value={s}>{OP_STATUS[s][lang]}</option>)}
        </Select>
        <Button variant="primary" loading={busy} onClick={go}>{tr('تغيير الحالة', 'Change status')}</Button>
      </div>
      {(needReason || reason) && <Textarea placeholder={tr('سبب القرار (مطلوب لتجاوز مانع)', 'Decision reason (required to override a block)')} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />}
      {(needReason || evidence) && <Input placeholder={tr('الدليل: رقم الشهادة الجديدة / مرجع الفحص / المستند المرفق', 'Evidence: new certificate no. / inspection reference / attached document')} value={evidence} onChange={(e) => setEvidence(e.target.value)} />}
      {msg}
    </div>
  );
}

/* ---------------------------------------------------------------- WhatsApp send (server side; token never in the browser) */
export const WA_KINDS: Array<{ id: string; ar: string; en: string }> = [
  { id: 'location_request', ar: 'طلب تحديث موقع المعدة', en: 'Location update request' },
  { id: 'status_request', ar: 'طلب تحديث حالة المعدة', en: 'Equipment status request' },
  { id: 'inspection_reminder', ar: 'تذكير بالفحص القادم', en: 'Upcoming inspection reminder' },
  { id: 'tuv_reminder', ar: 'تذكير بانتهاء TUV', en: 'TUV expiry reminder' },
  { id: 'daily_inspection', ar: 'طلب تقرير الفحص اليومي', en: 'Daily inspection report request' },
  { id: 'presence_confirm', ar: 'طلب تأكيد وجود المعدة بالموقع', en: 'Confirm equipment at site' },
  { id: 'maintenance_alert', ar: 'تنبيه للصيانة المطلوبة', en: 'Maintenance alert' },
  { id: 'missing_docs', ar: 'تنبيه للمستندات الناقصة', en: 'Missing documents alert' },
];

export function WhatsAppSend({ equipmentId, driverId }: { equipmentId: string; driverId?: string | null }) {
  const { tr, lang } = useLang();
  const { db, can, reload } = useApp();
  const { toast } = useToast();
  const [kind, setKind] = useState('status_request');
  const [busy, setBusy] = useState(false);
  const eq = db.equipment.find((e) => e.id === equipmentId);
  const did = driverId ?? eq?.assigned_driver_id ?? null;
  const driver = db.drivers.find((d) => d.id === did);
  if (!can('send_whatsapp')) return null;
  const disabled = !driver?.whatsapp_number;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
        <Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="whatsapp message type">{WA_KINDS.map((k) => <option key={k.id} value={k.id}>{lang === 'ar' ? k.ar : k.en}</option>)}</Select>
        <Button variant="success" disabled={disabled} loading={busy} onClick={async () => {
          setBusy(true);
          const r = await api<{ message_id?: string }>('whatsapp-send', { driver_id: did, equipment_id: equipmentId, kind });
          setBusy(false);
          if (r.ok) { toast(tr('أُرسلت الرسالة عبر WhatsApp Business', 'Message sent via WhatsApp Business')); void reload(); }
          else toast(r.status === 404 || r.status === 0 ? tr('خدمة WhatsApp غير متاحة في هذه البيئة (تتطلب النشر على Netlify مع Supabase ومفاتيح Meta)', 'WhatsApp service is not available here (needs Netlify deploy + Supabase + Meta keys)') : `${tr('فشل الإرسال', 'Send failed')}: ${r.error}`, 'error');
        }}><MessageCircle className="h-4 w-4" />{tr('إرسال', 'Send')}</Button>
      </div>
      {disabled && <p className="text-[11px] text-slate-500">{driver ? tr('السائق بلا رقم WhatsApp مسجل', 'Driver has no WhatsApp number') : tr('لا يوجد سائق مسند لهذه المعدة', 'No driver assigned to this equipment')}</p>}
    </div>
  );
}

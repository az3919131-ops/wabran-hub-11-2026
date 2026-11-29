import { Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Card, CardHeader, Field, Input, Notice, PageTitle, Select, Textarea, useToast } from '../components/ui/ui';
import type { Equipment } from '../data/types';
import { useLang } from '../i18n';
import { TYPE_NAME_AR, normalizeNp, parseDescription, typeCode } from '../lib/equipmentText';
import { uid } from '../lib/id';
import { parseExpiryText } from '../lib/tuv';
import { useApp } from '../store/AppProvider';

type Form = Partial<Equipment> & { cert_number?: string; cert_agency?: string; cert_inspection_date?: string; cert_expiry?: string };

export default function EquipmentFormPage() {
  const { id } = useParams();
  const { tr } = useLang();
  const { db, save } = useApp();
  const { toast } = useToast();
  const nav = useNavigate();
  const editing = db.equipment.find((e) => e.id === id);
  const [f, setF] = useState<Form>({ operational_status: 'unknown', active: true, project_id: db.projects[0]?.id ?? null });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (editing) setF(editing);
  }, [editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const np = normalizeNp(f.np_number);
  const duplicate = !!np && db.equipment.some((e) => normalizeNp(e.np_number) === np && e.id !== editing?.id);
  const guess = parseDescription(f.description);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!np) return setErr(tr('رقم NP مطلوب', 'NP number is required'));
    if (duplicate) return setErr(tr('رقم NP موجود مسبقاً — لا يُسمح بالتكرار', 'This NP number already exists — duplicates are not allowed'));
    if (!f.description?.trim()) return setErr(tr('الوصف مطلوب', 'Description is required'));
    if (f.cert_expiry && !parseExpiryText(f.cert_expiry).date) return setErr(tr('تاريخ انتهاء الشهادة غير صالح', 'Invalid certificate expiry date'));
    setBusy(true);
    try {
      const typeName = (f.equipment_type?.trim() || guess.type) as string;
      let typeId = db.equipment_types.find((t) => t.code === typeCode(typeName))?.id ?? null;
      if (!typeId) {
        const t = await save('equipment_types', { code: typeCode(typeName), name_en: typeName, name_ar: TYPE_NAME_AR[typeName] ?? typeName });
        typeId = t.id;
      }
      const { cert_number, cert_agency, cert_inspection_date, cert_expiry, ...eq } = f;
      const saved = await save('equipment', { ...eq, id: editing?.id, np_number: np, description: f.description!.trim(), equipment_type: typeName, equipment_type_id: typeId, manufacturer: f.manufacturer?.trim() || (editing ? f.manufacturer : guess.manufacturer) || null, operational_status: editing?.operational_status ?? 'unknown', active: true });
      if (!editing && cert_expiry) {
        const p = parseExpiryText(cert_expiry);
        await save('tuv_certificates', { id: uid(), equipment_id: saved.id, certificate_number: cert_number || null, inspection_agency: cert_agency || null, inspection_date: cert_inspection_date || null, parsed_expiry_date: p.date, original_expiry_text: cert_expiry, data_quality_status: p.quality, verification_status: 'not_independently_verified', is_current: true, source_file: 'manual entry' });
      }
      toast(tr('تم حفظ المعدة', 'Equipment saved'));
      nav(`/equipment/${saved.id}`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally {
      setBusy(false);
    }
  };

  const text = (k: keyof Form, label: string, props: { required?: boolean; hint?: string; dir?: 'ltr' } = {}) => (
    <Field label={label} required={props.required} hint={props.hint}>
      <Input value={(f[k] as string | null | undefined) ?? ''} onChange={(e) => set(k, e.target.value as never)} dir={props.dir} />
    </Field>
  );

  return (
    <form onSubmit={submit}>
      <PageTitle title={editing ? tr(`تعديل المعدة ${editing.np_number}`, `Edit equipment ${editing.np_number}`) : tr('إضافة معدة جديدة', 'Add new equipment')} subtitle={tr('الحقول غير المتوفرة اختيارية وتُعرض كـ «غير متوفر».', 'Fields that are not available are optional and shown as "not available".')} />
      {err && <Notice tone="red" className="mb-3">{err}</Notice>}
      <div className="space-y-4">
        <Card>
          <CardHeader title={tr('هوية المعدة', 'Equipment identification')} />
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="NP#" required hint={duplicate ? undefined : tr('المعرّف التشغيلي — يُحفظ كنص ويحتفظ بالأصفار البادئة', 'Operational ID — stored as text, leading zeros kept')}>
              <Input value={f.np_number ?? ''} onChange={(e) => set('np_number', e.target.value)} dir="ltr" inputMode="text" className={duplicate ? 'border-danger' : ''} />
              {duplicate && <span className="text-[11px] font-bold text-danger">{tr('موجود مسبقاً', 'Already exists')}</span>}
            </Field>
            {text('sl_number', 'SL#', { hint: tr('ليس معرفاً فريداً', 'not a unique identifier') })}
            <Field label={tr('الوصف', 'Description')} required className="sm:col-span-2 lg:col-span-1"><Input value={f.description ?? ''} onChange={(e) => set('description', e.target.value)} /></Field>
            <Field label={tr('نوع المعدة', 'Equipment type')} hint={f.description ? tr(`مقترح من الوصف: ${guess.type}`, `Suggested from description: ${guess.type}`) : undefined}>
              <Input list="type-list" value={f.equipment_type ?? ''} onChange={(e) => set('equipment_type', e.target.value)} placeholder={guess.type} />
              <datalist id="type-list">{db.equipment_types.map((t) => <option key={t.id} value={t.name_en} />)}</datalist>
            </Field>
            {text('manufacturer', tr('الشركة المصنعة', 'Manufacturer'))}
            {text('model', tr('الموديل', 'Model'))}
            {text('plate_number', tr('رقم اللوحة', 'Plate number'))}
            {text('serial_number', tr('الرقم التسلسلي', 'Serial number'))}
            {text('chassis_number', tr('رقم الشاسيه', 'Chassis number'))}
            {text('asset_number', tr('رقم الأصل', 'Asset number'))}
            <Field label={tr('المشروع', 'Project')}>
              <Select value={f.project_id ?? ''} onChange={(e) => set('project_id', e.target.value || null)}>
                <option value="">—</option>
                {db.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            {text('department', tr('الإدارة', 'Department'))}
            {text('contractor', tr('المقاول', 'Contractor'))}
          </div>
        </Card>

        <Card>
          <CardHeader title={tr('الإسناد والتشغيل', 'Assignment & operations')} />
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={tr('الموقع', 'Site')}>
              <Select value={f.site_id ?? ''} onChange={(e) => set('site_id', e.target.value || null)}>
                <option value="">—</option>
                {db.sites.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label={tr('السائق', 'Driver')}>
              <Select value={f.assigned_driver_id ?? ''} onChange={(e) => set('assigned_driver_id', e.target.value || null)}>
                <option value="">{tr('— غير مسندة', '— Unassigned')}</option>
                {db.drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
              </Select>
            </Field>
            <Field label={tr('المشغل', 'Operator')}>
              <Select value={f.assigned_operator_id ?? ''} onChange={(e) => set('assigned_operator_id', e.target.value || null)}>
                <option value="">{tr('— غير مسندة', '— Unassigned')}</option>
                {db.operators.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
              </Select>
            </Field>
            <Field label={tr('عداد المسافة', 'Odometer')}><Input type="number" min={0} value={f.odometer ?? ''} onChange={(e) => set('odometer', e.target.value === '' ? null : Number(e.target.value))} dir="ltr" /></Field>
            <Field label={tr('ساعات المحرك', 'Engine hours')}><Input type="number" min={0} value={f.engine_hours ?? ''} onChange={(e) => set('engine_hours', e.target.value === '' ? null : Number(e.target.value))} dir="ltr" /></Field>
            <Field label={tr('ملاحظات', 'Notes')} className="sm:col-span-2 lg:col-span-3"><Textarea value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
          </div>
          <div className="px-4 pb-4"><Notice>{tr('الحالة التشغيلية تبدأ «غير معروفة» وتتغير من ملف المعدة عبر قواعد الجاهزية (السلامة، الصيانة، TUV).', 'Operational status starts as "Unknown" and is changed from the equipment profile under the readiness rules (safety, maintenance, TUV).')}</Notice></div>
        </Card>

        {!editing && (
          <Card>
            <CardHeader title={tr('شهادة TUV (اختياري)', 'TUV certificate (optional)')} subtitle={tr('تُسجَّل «لم يتم التحقق منها مستقلاً» إلى أن يؤكدها مراجع معتمد.', 'Recorded as "Not independently verified" until an authorised reviewer confirms it.')} />
            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label={tr('رقم الشهادة', 'Certificate no.')}><Input value={f.cert_number ?? ''} onChange={(e) => set('cert_number', e.target.value)} dir="ltr" /></Field>
              <Field label={tr('جهة الفحص', 'Inspection agency')}><Input value={f.cert_agency ?? ''} onChange={(e) => set('cert_agency', e.target.value)} placeholder="TÜV AUSTRIA" /></Field>
              <Field label={tr('تاريخ الفحص', 'Inspection date')}><Input type="date" value={f.cert_inspection_date ?? ''} onChange={(e) => set('cert_inspection_date', e.target.value)} /></Field>
              <Field label={tr('تاريخ الانتهاء', 'Expiry date')}><Input type="date" value={f.cert_expiry ?? ''} onChange={(e) => set('cert_expiry', e.target.value)} /></Field>
            </div>
          </Card>
        )}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="submit" variant="brand" loading={busy}><Save className="h-4 w-4" />{tr('حفظ', 'Save')}</Button>
        <Button variant="outline" onClick={() => nav(-1)}>{tr('إلغاء', 'Cancel')}</Button>
      </div>
    </form>
  );
}

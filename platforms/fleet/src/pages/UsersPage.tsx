import { Check, Minus } from 'lucide-react';
import { Badge, Card, CardHeader, Notice, PageTitle, Select, useToast } from '../components/ui/ui';
import { ROLES, type Role } from '../data/types';
import { useLang } from '../i18n';
import { ROLE } from '../i18n/labels';
import { ROLE_CAPABILITIES, type Capability } from '../lib/permissions';
import { useApp } from '../store/AppProvider';

const CAP_LABEL: Record<Capability, [string, string]> = {
  view_fleet: ['عرض لوحات المعدات والتقارير', 'View fleet dashboards & reports'],
  view_locations: ['عرض مواقع المعدات', 'View equipment locations'],
  view_driver_contacts: ['عرض بيانات تواصل السائقين', 'View driver contact data'],
  edit_equipment: ['إضافة/تعديل المعدات', 'Add/edit equipment'],
  manage_assignments: ['إدارة التكليفات', 'Manage assignments'],
  update_status: ['تحديث الحالة التشغيلية', 'Update operational status'],
  approve: ['اعتماد الطلبات الحساسة', 'Approve sensitive requests'],
  manage_maintenance: ['إدارة الصيانة', 'Manage maintenance'],
  manage_inspections: ['إدارة الفحوصات', 'Manage inspections'],
  manage_safety: ['إدارة ملاحظات السلامة', 'Manage safety issues'],
  verify_certificates: ['قرار التحقق من الشهادات', 'Certificate verification decisions'],
  upload_documents: ['رفع المستندات', 'Upload documents'],
  import_data: ['استيراد Excel', 'Excel import'],
  send_whatsapp: ['مراسلة السائقين WhatsApp', 'WhatsApp messaging'],
  manage_drivers: ['إدارة السائقين والمشغلين', 'Manage drivers/operators'],
  manage_users: ['المستخدمون والصلاحيات', 'Users & roles'],
  manage_settings: ['الإعدادات', 'Settings'],
  view_audit: ['سجل العمليات', 'Audit log'],
  export_reports: ['تصدير التقارير', 'Export reports'],
  manage_integrations: ['SharePoint / التنبيهات', 'SharePoint / alerts'],
  report_own_status: ['تحديث موقف معدته', 'Report own equipment status'],
  share_own_location: ['مشاركة موقعه اختيارياً', 'Share own location (optional)'],
};

export default function UsersPage() {
  const { tr, lang, dateTime } = useLang();
  const { db, save, mode, user } = useApp();
  const { toast } = useToast();
  const caps = Object.keys(CAP_LABEL) as Capability[];
  return (
    <div>
      <PageTitle title={tr('المستخدمون والصلاحيات', 'Users & Permissions')} subtitle={tr('الصلاحيات تُفرض في قاعدة البيانات (Row Level Security) وليس في الواجهة فقط', 'Permissions are enforced in the database (Row Level Security), not just in the UI')} />
      {mode === 'local' && <Notice tone="yellow" className="mb-4" title={tr('وضع محلي', 'Local mode')}>{tr('الدخول والصلاحيات تُدار من «المستخدمون» في منصة الوبران، والدور هنا يتبع صلاحية الحساب على منصة المعدات.', 'Accounts and permissions are managed under Users in the Wabran hub; the role here follows the account’s equipment permission.')}</Notice>}
      {mode === 'supabase' && (
        <Card className="mb-4">
          <CardHeader title={tr('المستخدمون', 'Users')} subtitle={tr('أنشئ المستخدم من Supabase ← Authentication ← Add user؛ يظهر هنا بدور «مشاهد» ثم يرقّيه المدير.', 'Create the user in Supabase → Authentication → Add user; they appear here as "Viewer" and an admin promotes them.')} />
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>{tr('الاسم', 'Name')}</th><th>{tr('البريد', 'E-mail')}</th><th>{tr('الدور', 'Role')}</th><th>{tr('سائق مرتبط', 'Linked driver')}</th><th>{tr('نشط', 'Active')}</th><th>{tr('أُنشئ', 'Created')}</th></tr></thead>
            <tbody>{db.users_profiles.map((u) => (
              <tr key={u.id}>
                <td className="font-bold">{u.full_name}</td><td className="ltr">{u.email}</td>
                <td><Select value={u.role} disabled={u.id === user?.id} onChange={async (e) => { await save('users_profiles', { id: u.id, role: e.target.value as Role }, { audit: 'role_change' }); toast(tr('تم تغيير الدور', 'Role changed')); }}>{ROLES.map((r) => <option key={r} value={r}>{ROLE[r][lang]}</option>)}</Select></td>
                <td><Select value={u.driver_id ?? ''} onChange={(e) => void save('users_profiles', { id: u.id, driver_id: e.target.value || null })}><option value="">—</option>{db.drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</Select></td>
                <td><input type="checkbox" className="accent-teal" checked={u.active} disabled={u.id === user?.id} onChange={(e) => void save('users_profiles', { id: u.id, active: e.target.checked }, { audit: 'user_active_change' })} /></td>
                <td className="text-xs">{u.created_at ? dateTime(u.created_at) : '—'}</td>
              </tr>))}</tbody></table>
            {db.users_profiles.length === 0 && <div className="p-6 text-center text-sm text-slate-500">{tr('لا تملك صلاحية عرض المستخدمين أو لا يوجد مستخدمون.', 'No permission to list users or none exist.')}</div>}
          </div>
        </Card>
      )}
      <Card>
        <CardHeader title={tr('مصفوفة الصلاحيات', 'Permission matrix')} />
        <div className="overflow-x-auto">
          <table className="tbl"><thead><tr><th>{tr('الصلاحية', 'Capability')}</th>{ROLES.map((r) => <th key={r} className="text-center">{ROLE[r][lang]}</th>)}</tr></thead>
            <tbody>{caps.map((c) => <tr key={c}><td className="font-bold">{CAP_LABEL[c][lang === 'ar' ? 0 : 1]}</td>{ROLES.map((r) => <td key={r} className="text-center">{ROLE_CAPABILITIES[r].includes(c) ? <Check className="mx-auto h-4 w-4 text-success" /> : <Minus className="mx-auto h-4 w-4 text-slate-300" />}</td>)}</tr>)}</tbody></table>
        </div>
        <div className="p-3"><Badge tone="blue">{tr('السائق يرى معداته وبياناته فقط (RLS)', 'A driver sees only their own equipment and data (RLS)')}</Badge></div>
      </Card>
    </div>
  );
}

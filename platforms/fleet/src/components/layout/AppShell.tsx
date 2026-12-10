import { GUARD_EVENT, hubLinked, onHubLink } from '../../data/hubSync';
import {
  BarChart3, Bell, CalendarCheck, CalendarX, CheckCircle2, ClipboardCheck, FileUp, HardHat, History, LayoutDashboard, Languages, LogOut, MapPin, Menu,
  MessageCircle, OctagonX, PlusCircle, ScanSearch, Settings, Share2, ShieldCheck, Split, Truck, UserCog, Users, Wrench, X, DatabaseZap, Database,
} from 'lucide-react';
import { useEffect, useState, type ComponentType } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useLang } from '../../i18n';
import { ROLE } from '../../i18n/labels';
import { ROUTE_CAPABILITY } from '../../lib/permissions';
import { useApp } from '../../store/AppProvider';
import { Badge, Button, Spinner, cn } from '../ui/ui';

interface Item {
  key: string;
  path: string;
  icon: ComponentType<{ className?: string }>;
  ar: string;
  en: string;
}
const ITEMS: Item[] = [
  { key: 'dashboard', path: '/', icon: LayoutDashboard, ar: 'لوحة الإدارة التنفيذية', en: 'Executive Dashboard' },
  { key: 'import', path: '/import', icon: FileUp, ar: 'مركز استيراد Excel', en: 'Excel Import Center' },
  { key: 'equipment', path: '/equipment', icon: Truck, ar: 'جميع المعدات', en: 'All Equipment' },
  { key: 'equipment/new', path: '/equipment/new', icon: PlusCircle, ar: 'إضافة معدة جديدة', en: 'Add Equipment' },
  { key: 'locations', path: '/locations', icon: MapPin, ar: 'مواقع المعدات', en: 'Equipment Locations' },
  { key: 'drivers', path: '/drivers', icon: Users, ar: 'إدارة السائقين', en: 'Drivers' },
  { key: 'operators', path: '/operators', icon: HardHat, ar: 'إدارة المشغلين', en: 'Operators' },
  { key: 'tuv', path: '/tuv', icon: ShieldCheck, ar: 'شهادات TUV', en: 'TUV Certificates' },
  { key: 'inspections', path: '/inspections', icon: ClipboardCheck, ar: 'الفحص الدوري', en: 'Periodic Inspection' },
  { key: 'maintenance', path: '/maintenance', icon: Wrench, ar: 'الصيانة', en: 'Maintenance' },
  { key: 'ready', path: '/ready', icon: CheckCircle2, ar: 'المعدات الجاهزة للعمل', en: 'Ready Equipment' },
  { key: 'stopped', path: '/stopped', icon: OctagonX, ar: 'المعدات المتوقفة', en: 'Stopped Equipment' },
  { key: 'needs-inspection', path: '/needs-inspection', icon: ScanSearch, ar: 'المعدات التي تحتاج فحصاً', en: 'Needs Inspection' },
  { key: 'expired', path: '/expired', icon: CalendarX, ar: 'المعدات ذات الشهادات المنتهية', en: 'Expired Certificates' },
  { key: 'assignments', path: '/assignments', icon: Split, ar: 'توزيع المعدات على المواقع', en: 'Equipment Assignments' },
  { key: 'daily', path: '/daily', icon: CalendarCheck, ar: 'الحالة اليومية للمعدات', en: 'Daily Equipment Status' },
  { key: 'whatsapp', path: '/whatsapp', icon: MessageCircle, ar: 'تحديثات WhatsApp', en: 'WhatsApp Updates' },
  { key: 'sharepoint', path: '/sharepoint', icon: Share2, ar: 'SharePoint Center', en: 'SharePoint Center' },
  { key: 'alerts', path: '/alerts', icon: Bell, ar: 'مركز التنبيهات', en: 'Alerts Center' },
  { key: 'reports', path: '/reports', icon: BarChart3, ar: 'التقارير', en: 'Reports' },
  { key: 'audit', path: '/audit', icon: History, ar: 'سجل العمليات', en: 'Audit Log' },
  { key: 'users', path: '/users', icon: UserCog, ar: 'المستخدمون والصلاحيات', en: 'Users & Roles' },
  { key: 'settings', path: '/settings', icon: Settings, ar: 'الإعدادات', en: 'Settings' },
];
const DRIVER_ITEMS: Item[] = [{ key: 'my-equipment', path: '/my-equipment', icon: Truck, ar: 'معداتي', en: 'My Equipment' }];

export function Footer({ className }: { className?: string }) {
  return (
    <footer className={cn('py-4 text-center text-xs text-slate-500', className)}>
      <div dir="ltr" className="whitespace-pre font-bold text-navy">Project manager  Eng  Ahmed Zahran</div>
      <div className="mt-0.5 text-[10.5px]">شركة ناصر مانع الوبران وشركاه · السعودية للطاقة — مشاريع منطقة نجران</div>
    </footer>
  );
}

const GUARD_TEXT: Record<string, string> = {
  SAFETY_HOLD: 'Safety Hold: ملاحظة سلامة حرجة مفتوحة',
  APPROVAL_REQUIRED: 'يحتاج اعتماداً موثقاً من مسؤول مخوّل',
  REVIEW_RECORD_REQUIRED: 'يحتاج مراجعة موثقة (القرار، السبب، الدليل، الوقت)',
  DRIVER_SCOPE: 'خارج نطاق المعدات المسندة للسائق',
  READ_ONLY: 'صلاحيتك عرض فقط',
  EQUIPMENT_DELETE_ADMIN_ONLY: 'حذف المعدات للمدير فقط',
  SAFETY_DELETE_FORBIDDEN: 'لا تُحذف ملاحظة سلامة مفتوحة',
  USERS_ADMIN_ONLY: 'إدارة المستخدمين للمدير فقط',
};

/** The hub refused a save: show why (the page already shows the server copy again). */
function GuardRejections() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ message: string; errors: Array<{ code: string; np?: string }> }>).detail;
      const lines = [...new Set(d.errors.map((x) => `${x.np ? `NP# ${x.np}: ` : ''}${GUARD_TEXT[x.code] ?? x.code}`))].slice(0, 6);
      setMsg(`${d.message}${lines.length ? ' — ' + lines.join(' · ') : ''}`);
    };
    window.addEventListener(GUARD_EVENT, on);
    return () => window.removeEventListener(GUARD_EVENT, on);
  }, []);
  if (!msg) return null;
  return (
    <div role="alert" data-testid="guard-rejected" className="no-print mx-3 mt-3 flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm font-bold text-danger sm:mx-5">
      <span className="flex-1">{msg}</span>
      <button type="button" className="text-xs underline" onClick={() => setMsg(null)}>إغلاق</button>
    </div>
  );
}

export function AppShell() {
  const [linked, setLinked] = useState(hubLinked());
  useEffect(() => { const off = onHubLink(setLinked); return () => { off(); }; }, []);
  const { tr, lang, setLang } = useLang();
  const { user, signOut, can, alerts, mode, loading, error, reload, db } = useApp();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  const items = (user?.role === 'driver' ? DRIVER_ITEMS : ITEMS).filter((i) => can(ROUTE_CAPABILITY[i.key] ?? 'view_fleet'));
  const critical = alerts.filter((a) => a.severity === 'critical').length;

  const nav = (
    <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3" aria-label="main">
      {items.map((i) => (
        <NavLink
          key={i.key}
          to={i.path}
          end={i.path === '/'}
          className={({ isActive }) => cn('flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-bold transition-colors', isActive ? 'bg-teal text-white' : 'text-white/75 hover:bg-white/10 hover:text-white')}
        >
          <i.icon className="h-4 w-4 shrink-0" />
          <span className="truncate">{lang === 'ar' ? i.ar : i.en}</span>
          {i.key === 'alerts' && critical > 0 && <span className="ms-auto rounded-full bg-danger px-1.5 text-[10px] text-white">{critical}</span>}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen lg:flex">
      {/* desktop sidebar */}
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-navy lg:flex">
        <Brand />
        {nav}
      </aside>
      {/* mobile drawer */}
      {open && (
        <div className="no-print fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-navy/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 start-0 flex w-72 max-w-[85vw] flex-col bg-navy shadow-2xl">
            <button className="absolute end-2 top-2 rounded p-1 text-white/70" onClick={() => setOpen(false)} aria-label="close menu"><X className="h-5 w-5" /></button>
            <Brand />
            {nav}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex items-center gap-2 border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur sm:px-5">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label="menu"><Menu className="h-5 w-5" /></Button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-extrabold text-navy">EQUIPMENT CONTROL CENTER — {tr('مركز التحكم بالمعدات ووسائل النقل', 'Equipment & Transport Control')}</div>
            <div className="truncate text-[11px] text-slate-500">{tr('شركة ناصر مانع الوبران وشركاه · السعودية للطاقة — مشاريع منطقة نجران', 'Nasser Mane Al-Wabran Co. · Saudi Energy — Najran Region Projects')}</div>
          </div>
          <Badge tone={mode === 'supabase' || linked ? 'green' : 'orange'} title={mode === 'supabase' ? 'Supabase PostgreSQL' : linked ? 'Wabran Najran hub — shared store' : 'IndexedDB (this browser only)'}>
            {mode === 'supabase' || linked ? <Database className="h-3 w-3" /> : <DatabaseZap className="h-3 w-3" />}
            <span className="hidden sm:inline">{mode === 'supabase' ? tr('قاعدة بيانات مشتركة', 'Shared database') : linked ? tr('مرتبطة بمنصة الوبران', 'Linked to Wabran hub') : tr('وضع محلي', 'Local mode')}</span>
          </Badge>
          <Link to="/alerts" className="relative rounded-lg p-2 hover:bg-slate-100" aria-label="alerts">
            <Bell className="h-5 w-5" />
            {critical > 0 && <span className="absolute -end-0.5 -top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-bold text-white">{critical}</span>}
          </Link>
          <Button variant="outline" size="sm" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} aria-label="language"><Languages className="h-4 w-4" />{lang === 'ar' ? 'EN' : 'عربي'}</Button>
          <div className="hidden text-end sm:block">
            <div className="text-xs font-bold leading-tight">{user?.name}</div>
            <div className="text-[10px] text-slate-500">{user && ROLE[user.role]?.[lang]}</div>
          </div>
          <Button variant="ghost" size="icon" onClick={() => void signOut()} aria-label="sign out" title={tr('تسجيل الخروج', 'Sign out')}><LogOut className="h-4 w-4" /></Button>
        </header>
        <GuardRejections />

        {mode === 'local' && !linked && (
          <div className="no-print border-b border-warning/40 bg-warning/10 px-4 py-2 text-xs font-bold text-orange-800">
            {tr('وضع محلي: البيانات محفوظة في هذا المتصفح فقط ولا تُشارك مع الأجهزة الأخرى ولا مع SharePoint/WhatsApp. اضبط VITE_SUPABASE_URL و VITE_SUPABASE_PUBLISHABLE_KEY لتفعيل القاعدة المشتركة (انظر README).', 'Local mode: data lives only in this browser — not shared with other devices, SharePoint or WhatsApp. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to enable the shared database (see README).')}
          </div>
        )}

        <main className="min-w-0 flex-1 px-3 py-4 sm:px-5 sm:py-6">
          {error ? (
            <div className="card mx-auto max-w-lg p-6 text-center">
              <p className="mb-3 text-sm font-bold text-danger">{tr('تعذر تحميل البيانات', 'Could not load data')}</p>
              <p className="mb-4 break-words text-xs text-slate-500">{error}</p>
              <Button onClick={() => void reload()}>{tr('إعادة المحاولة', 'Retry')}</Button>
            </div>
          ) : loading && db.equipment.length === 0 ? (
            <div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>
          ) : (
            <Outlet />
          )}
        </main>
        <Footer />
      </div>
    </div>
  );
}

function Brand() {
  const { tr } = useLang();
  return (
    <div className="flex items-center gap-2.5 border-b border-white/10 px-4 py-4">
      <img src="/wabran-logo.png" alt="" className="h-10 w-10 rounded-lg bg-white object-contain p-0.5" />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-sm font-extrabold text-white">EQUIPMENT CONTROL</div>
        <div className="truncate text-[10px] text-white/60">{tr('مركز التحكم بالمعدات والنقل', 'Equipment Control Center')}</div>
      </div>
    </div>
  );
}

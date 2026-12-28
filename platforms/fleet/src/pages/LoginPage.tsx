import { Truck } from 'lucide-react';
import { useState } from 'react';
import { Footer } from '../components/layout/AppShell';
import { Button, Field, Input, Notice } from '../components/ui/ui';
import { useLang } from '../i18n';
import { useApp } from '../store/AppProvider';

export default function LoginPage() {
  const { tr, lang, setLang } = useLang();
  const { mode, signIn } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-br from-navy via-navy-700 to-brand">
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <div className="mb-5 flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-teal"><Truck className="h-6 w-6 text-white" /></div>
            <div>
              <h1 className="text-lg font-extrabold leading-tight">SMART FLEET &amp; EQUIPMENT CONTROL CENTER</h1>
              <p className="text-xs text-slate-500">{tr('شركة ناصر مانع الوبران وشركاه · السعودية للطاقة — مشاريع منطقة نجران', 'Saudi Energy — Najran Region Projects')}</p>
            </div>
          </div>

          {mode === 'supabase' ? (
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setErr(await signIn(email.trim(), password));
                setBusy(false);
              }}
            >
              <Field label={tr('البريد الإلكتروني', 'Email')}><Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" /></Field>
              <Field label={tr('كلمة المرور', 'Password')}><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" /></Field>
              {err && <Notice tone="red">{err}</Notice>}
              <Button type="submit" loading={busy} className="w-full" size="lg">{tr('تسجيل الدخول', 'Sign in')}</Button>
              <p className="text-center text-[11px] text-slate-500">{tr('الحسابات يُنشئها مدير النظام — لا يوجد تسجيل ذاتي.', 'Accounts are created by the administrator — there is no self-registration.')}</p>
            </form>
          ) : (
            // Normally the hub sign-in screen (wabran-nav.js) covers this page; it is seen only when that script did not load.
            <div className="space-y-3">
              <Notice tone="yellow" title={tr('تعذّر تحميل شاشة الدخول', 'The sign-in screen did not load')}>
                {tr('الدخول بحساب منصة الوبران فقط. تحقق من الاتصال ومن مانع الإعلانات ثم أعد المحاولة.', 'Sign-in uses your Wabran hub account only. Check your connection and ad blocker, then try again.')}
              </Notice>
              <Button className="w-full" size="lg" onClick={() => location.reload()}>{tr('إعادة المحاولة', 'Try again')}</Button>
            </div>
          )}
          <div className="mt-4 text-center"><button className="text-xs font-bold text-brand underline" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'عربي'}</button></div>
        </div>
      </div>
      <Footer className="text-white/80" />
    </div>
  );
}

import { Truck } from 'lucide-react';
import { useState } from 'react';
import { Footer } from '../components/layout/AppShell';
import { Button, Field, Input, Notice, Select } from '../components/ui/ui';
import { useLang } from '../i18n';
import { ROLE } from '../i18n/labels';
import { ROLES, type Role } from '../data/types';
import { RESET_MAIL_TO } from '../lib/localAuth';
import { api } from '../lib/api';
import { getSupabase } from '../data/supabaseAdapter';
import { useApp } from '../store/AppProvider';

export default function LoginPage() {
  const { tr, lang, setLang } = useLang();
  const { mode, signIn, localLogin, localAdminLogin } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('admin');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const masked = RESET_MAIL_TO.replace(/^(..).*(.@)/, '$1•••$2');

  const forgot = async () => {
    setErr(null);
    setInfo(null);
    setBusy(true);
    if (mode === 'supabase') {
      if (!email.trim()) { setBusy(false); return setErr(tr('اكتب بريدك أولاً ثم اضغط «نسيت كلمة المرور»', 'Enter your e-mail first, then press "Forgot password"')); }
      const { error } = await getSupabase().auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin });
      setBusy(false);
      return error ? setErr(error.message) : setInfo(tr('إن كان البريد مسجلاً فسيصله رابط إعادة التعيين.', 'If the address is registered, a reset link is on its way.'));
    }
    const r = await api('auth-forgot', {});
    setBusy(false);
    if (r.ok && (r.data as { sent?: boolean } | null)?.sent) setInfo(tr(`أُرسل رابط إعادة تعيين كلمة المرور إلى ${masked} (صالح 30 دقيقة).`, `A password-reset link was sent to ${masked} (valid 30 minutes).`));
    else if (r.status === 429) setErr(tr('انتظر دقيقة قبل طلب رسالة أخرى.', 'Wait a minute before requesting another e-mail.'));
    else setErr(tr(`تعذر إرسال البريد: ${r.error ?? r.status}. (يتطلب إعداد مزود البريد على الخادم)`, `Could not send the e-mail: ${r.error ?? r.status}. (needs the mail provider configured on the server)`));
  };

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-br from-navy via-navy-700 to-brand">
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <div className="mb-5 flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-teal"><Truck className="h-6 w-6 text-white" /></div>
            <div>
              <h1 className="text-lg font-extrabold leading-tight">SMART FLEET &amp; EQUIPMENT CONTROL CENTER</h1>
              <p className="text-xs text-slate-500">{tr('الشركة السعودية للكهرباء — منطقة نجران', 'Saudi Electricity Company — Najran')}</p>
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
              {info && <Notice tone="green">{info}</Notice>}
              <Button type="submit" loading={busy} className="w-full" size="lg">{tr('تسجيل الدخول', 'Sign in')}</Button>
              <button type="button" onClick={() => void forgot()} className="w-full text-center text-xs font-bold text-brand underline">{tr('نسيت كلمة المرور؟', 'Forgot password?')}</button>
              <p className="text-center text-[11px] text-slate-500">{tr('الحسابات يُنشئها مدير النظام — لا يوجد تسجيل ذاتي.', 'Accounts are created by the administrator — there is no self-registration.')}</p>
            </form>
          ) : (
            <div className="space-y-4">
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  setErr(null);
                  const ok = await localAdminLogin(email, password);
                  if (!ok) setErr(tr('البريد أو كلمة المرور غير صحيحة', 'Incorrect e-mail or password'));
                  setBusy(false);
                }}
              >
                <Field label={tr('البريد الإلكتروني', 'Email')}><Input type="text" inputMode="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" /></Field>
                <Field label={tr('كلمة المرور', 'Password')}><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" /></Field>
                {err && <Notice tone="red">{err}</Notice>}
                {info && <Notice tone="green">{info}</Notice>}
                <Button type="submit" loading={busy} className="w-full" size="lg">{tr('تسجيل الدخول', 'Sign in')}</Button>
                <button type="button" onClick={() => void forgot()} className="w-full text-center text-xs font-bold text-brand underline">{tr('نسيت كلمة المرور؟', 'Forgot password?')}</button>
              </form>
              <details className="rounded-lg border border-slate-200 p-3 text-sm">
                <summary className="cursor-pointer font-bold">{tr('وضع التجربة والتدريب (بدون كلمة مرور)', 'Training mode (no password)')}</summary>
                <form
                  className="mt-3 space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    localLogin(name.trim() || ROLE[role][lang], role);
                  }}
                >
                  <Notice tone="yellow" title={tr('وضع محلي (بدون قاعدة بيانات مشتركة)', 'Local mode (no shared database)')}>
                    {tr('لم يتم ربط Supabase بعد. البيانات داخل هذا المتصفح فقط، والأدوار هنا للتدريب وليست حماية حقيقية.', 'Supabase is not connected yet. Data lives only in this browser; roles here are for training, not real access control.')}
                  </Notice>
                  <Field label={tr('الاسم', 'Name')}><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('اسم المستخدم', 'User name')} /></Field>
                  <Field label={tr('الدور', 'Role')}>
                    <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                      {ROLES.map((r) => <option key={r} value={r}>{ROLE[r][lang]}</option>)}
                    </Select>
                  </Field>
                  <Button type="submit" variant="outline" className="w-full">{tr('دخول تجريبي', 'Enter (training)')}</Button>
                </form>
              </details>
            </div>
          )}
          <div className="mt-4 text-center"><button className="text-xs font-bold text-brand underline" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'عربي'}</button></div>
        </div>
      </div>
      <Footer className="text-white/80" />
    </div>
  );
}

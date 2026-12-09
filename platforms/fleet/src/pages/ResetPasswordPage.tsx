import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { Footer } from '../components/layout/AppShell';
import { Button, Field, Input, Notice } from '../components/ui/ui';
import { getSupabase } from '../data/supabaseAdapter';
import { useLang } from '../i18n';
import { api } from '../lib/api';
import { passwordPolicyError } from '../lib/localAuth';
import { useApp } from '../store/AppProvider';

/** Landing page of the reset e-mail link (?reset=<token>) — or of Supabase's recovery link. */
export default function ResetPasswordPage() {
  const { tr } = useLang();
  const { mode, finishRecovery } = useApp();
  const token = new URLSearchParams(location.search).get('reset') ?? '';
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const pe = passwordPolicyError(pw);
    if (pe) return setErr(pe === 'short' ? tr('8 أحرف على الأقل', 'At least 8 characters') : tr('يجب أن تحوي حروفاً وأرقاماً', 'Must contain letters and digits'));
    if (pw !== pw2) return setErr(tr('كلمتا المرور غير متطابقتين', 'Passwords do not match'));
    setBusy(true);
    if (mode === 'supabase') {
      const { error } = await getSupabase().auth.updateUser({ password: pw });
      setBusy(false);
      if (error) return setErr(error.message);
    } else {
      const r = await api('auth-reset', { token, password: pw });
      setBusy(false);
      if (!r.ok) return setErr(r.status === 410 ? tr('الرابط منتهي أو استُخدم من قبل — اطلب رابطاً جديداً.', 'Link expired or already used — request a new one.') : (r.error ?? `HTTP ${r.status}`));
    }
    setDone(true);
  };
  const toLogin = () => {
    history.replaceState(null, '', location.pathname);
    if (mode === 'supabase') finishRecovery();
    else location.reload();
  };

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-br from-navy via-navy-700 to-brand">
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-teal"><KeyRound className="h-5 w-5 text-white" /></div><h1 className="text-lg font-extrabold">{tr('تعيين كلمة مرور جديدة', 'Set a new password')}</h1></div>
          {done ? (
            <div className="space-y-3"><Notice tone="green">{tr('تم تغيير كلمة المرور. سجّل الدخول بها الآن.', 'Password changed. Sign in with it now.')}</Notice><Button className="w-full" size="lg" onClick={toLogin}>{tr('إلى تسجيل الدخول', 'Go to sign in')}</Button></div>
          ) : (
            <form className="space-y-3" onSubmit={submit}>
              <Field label={tr('كلمة المرور الجديدة', 'New password')} hint={tr('8 أحرف على الأقل، بحروف وأرقام', 'min 8 characters, letters and digits')}><Input type="password" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)} dir="ltr" /></Field>
              <Field label={tr('تأكيد كلمة المرور', 'Confirm password')}><Input type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} dir="ltr" /></Field>
              {err && <Notice tone="red">{err}</Notice>}
              <Button type="submit" loading={busy} className="w-full" size="lg">{tr('حفظ كلمة المرور', 'Save password')}</Button>
            </form>
          )}
        </div>
      </div>
      <Footer className="text-white/80" />
    </div>
  );
}

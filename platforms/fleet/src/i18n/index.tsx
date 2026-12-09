import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { fmtAgo, fmtDate, fmtDateTime } from '../lib/dates';
import { pick, type L, type Lang } from './labels';

interface LangCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  /** inline translation: tr('عربي', 'English') */
  tr: (ar: string, en: string) => string;
  lbl: (map: Record<string, L>, key: string | null | undefined) => string;
  date: (ymd: string | null | undefined) => string;
  dateTime: (iso: string | null | undefined) => string;
  ago: (iso: string | null | undefined) => string;
  num: (n: number | null | undefined, digits?: number) => string;
  dir: 'rtl' | 'ltr';
}

const Ctx = createContext<LangCtx | null>(null);
const KEY = 'fleet-lang';

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      return (localStorage.getItem(KEY) as Lang) === 'en' ? 'en' : 'ar';
    } catch {
      return 'ar';
    }
  });
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* private mode */
    }
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const value = useMemo<LangCtx>(() => {
    const locale = lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB';
    return {
      lang,
      setLang,
      tr: (ar, en) => (lang === 'ar' ? ar : en),
      lbl: (map, key) => pick(map, key, lang),
      date: (d) => fmtDate(d, locale),
      dateTime: (d) => fmtDateTime(d, locale),
      ago: (d) => fmtAgo(d, lang),
      num: (n, digits = 0) => (n === null || n === undefined || Number.isNaN(n) ? '—' : new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(n)),
      dir: lang === 'ar' ? 'rtl' : 'ltr',
    };
  }, [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLang(): LangCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('LangProvider missing');
  return c;
}

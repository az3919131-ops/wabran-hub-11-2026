/**
 * Date helpers. All business dates are evaluated in the Saudi timezone (Asia/Riyadh, UTC+3, no DST).
 * Dates are carried as ISO "YYYY-MM-DD" strings so that they never shift with the browser timezone.
 */
export const SAUDI_TZ = 'Asia/Riyadh';
export const MS_DAY = 86_400_000;

/** Today's calendar date in Riyadh as YYYY-MM-DD (or the calendar date of `now` in Riyadh). */
export function todayInRiyadh(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SAUDI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}

/** Hour (0-23) and weekday (0=Sun) in Riyadh. Used by the schedulers. */
export function riyadhClock(now: Date = new Date()): { hour: number; minute: number; weekday: number; day: number; date: string } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: SAUDI_TZ,
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
    weekday: 'short',
    day: 'numeric',
  });
  const parts = fmt.formatToParts(now);
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday'));
  return {
    hour: Number(g('hour')) % 24,
    minute: Number(g('minute')),
    weekday: wd,
    day: Number(g('day')),
    date: todayInRiyadh(now),
  };
}

/** Validates a real calendar date. */
export function isValidYmd(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function toYmd(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Whole days between two YYYY-MM-DD dates (b - a). */
export function diffDays(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / MS_DAY);
}

export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return toYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** Age of a timestamp in whole hours (relative to `now`). */
export function ageHours(iso: string | null | undefined, now: Date = new Date()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return (now.getTime() - t) / 3_600_000;
}

/** True when an ISO timestamp falls on the same Riyadh calendar day as `now`. */
export function isSameRiyadhDay(iso: string | null | undefined, now: Date = new Date()): boolean {
  if (!iso) return false;
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return false;
  return todayInRiyadh(t) === todayInRiyadh(now);
}

export function fmtDate(ymd: string | null | undefined, locale = 'ar-SA-u-ca-gregory-nu-latn'): string {
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

export function fmtDateTime(iso: string | null | undefined, locale = 'ar-SA-u-ca-gregory-nu-latn'): string {
  if (!iso) return '—';
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    timeZone: SAUDI_TZ,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(t);
}

export function fmtAgo(iso: string | null | undefined, lang: 'ar' | 'en' = 'ar', now: Date = new Date()): string {
  const h = ageHours(iso, now);
  if (h === null) return lang === 'ar' ? 'لا يوجد' : 'None';
  if (h < 1) return lang === 'ar' ? 'منذ دقائق' : 'minutes ago';
  if (h < 48) return lang === 'ar' ? `منذ ${Math.floor(h)} ساعة` : `${Math.floor(h)} h ago`;
  const d = Math.floor(h / 24);
  return lang === 'ar' ? `منذ ${d} يوماً` : `${d} d ago`;
}

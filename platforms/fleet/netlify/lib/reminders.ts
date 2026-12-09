/**
 * Scheduled reminder engine. Pure orchestration over injected dependencies so the same code runs in
 * production (Supabase + real mail provider) and in tests (in-memory store + fake mailer).
 */
import type { Db, NotificationLog } from '../../src/data/types';
import { buildReminders, isoWeekKey, type ReminderItem } from '../../src/lib/alerts';
import { riyadhClock, todayInRiyadh } from '../../src/lib/dates';
import { buildDailyReport, buildReminderDigest, type ReportEmail } from '../../src/lib/emailTemplates';
import { uid } from '../../src/lib/id';
import { buildViews } from '../../src/lib/readiness';
import { REPORTS } from '../../src/lib/reports';
import { isValidEmail, resolveSettings } from '../../src/lib/settings';
import { buildXlsx } from '../../src/lib/xlsxIO';
import type { MailMessage, Mailer } from './mailer';

export const MAX_ATTEMPTS = 5;
export const RETRY_MINUTES = 30;

export interface LogStore {
  existingKeys(keys: string[]): Promise<Set<string>>;
  insert(row: NotificationLog): Promise<boolean>; // false when the dedupe key already exists
  update(id: string, patch: Partial<NotificationLog>): Promise<void>;
  failedDue(now: Date): Promise<NotificationLog[]>;
}

export interface RunResult {
  skippedReason?: string;
  digestItems: number;
  sent: string[];
  failed: string[];
  duplicates: number;
}

const itemEnabled = (type: ReminderItem['type'], n: ReturnType<typeof resolveSettings>['notifications']) =>
  type === 'tuv_expiry' || type === 'tuv_expired' ? n.tuv_expiry : type === 'missing_documents' ? n.missing_documents : type === 'driver_update' ? n.driver_updates : n.maintenance;

export function effectiveRecipient(db: Db, envEmail?: string): { to: string | null; reason?: string } {
  const s = resolveSettings(db.system_settings);
  const to = (s.admin_alert_email || envEmail || '').trim();
  if (!s.notifications.email_enabled) return { to: null, reason: 'e-mail notifications disabled' };
  if (!isValidEmail(to)) return { to: null, reason: 'ADMIN_ALERT_EMAIL missing or invalid' };
  if (!s.admin_alert_email_verified) return { to: null, reason: 'ADMIN_ALERT_EMAIL not verified' };
  return { to };
}

async function deliver(mailer: Mailer, store: LogStore, msg: MailMessage, logs: NotificationLog[], now: Date): Promise<{ ok: boolean }> {
  const res = await mailer(msg);
  // success is recorded only if the provider returned an id
  for (const l of logs) {
    await store.update(l.id, res.ok && res.id ? { status: 'sent', provider_message_id: res.id, sent_at: now.toISOString(), attempts: l.attempts + 1, error: null, next_retry_at: null } : { status: 'failed', error: res.error ?? 'provider returned no id', attempts: l.attempts + 1, next_retry_at: new Date(now.getTime() + RETRY_MINUTES * 60_000).toISOString() });
  }
  return { ok: !!(res.ok && res.id) };
}

const mkLog = (over: Partial<NotificationLog> & Pick<NotificationLog, 'type' | 'recipient' | 'dedupe_key'>): NotificationLog => ({ id: uid(), channel: 'email', status: 'queued', attempts: 0, ...over });

export function reportAttachment(db: Db, now: Date, lang: 'ar' | 'en' = 'ar') {
  const s = resolveSettings(db.system_settings);
  const views = buildViews(db, s, now);
  const pick = ['executive_summary', 'tuv_expiry', 'tuv_expired', 'no_tuv', 'equipment_master'];
  const sheets = pick.map((id) => {
    const def = REPORTS.find((r) => r.id === id)!;
    const r = def.run({ views, db, settings: s, now, lang });
    return { name: (lang === 'ar' ? def.ar : def.en).slice(0, 28), rows: r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c, row[i] ?? '']))) };
  });
  return buildXlsx(sheets);
}

/** Daily 08:00 (Asia/Riyadh) job: reminders digest + daily/weekly/monthly reports. Safe to run any number of times. */
export async function runScheduled(opts: { db: Db; store: LogStore; mailer: Mailer; now: Date; envAdminEmail?: string }): Promise<RunResult> {
  const { db, store, mailer, now } = opts;
  const settings = resolveSettings(db.system_settings);
  const result: RunResult = { digestItems: 0, sent: [], failed: [], duplicates: 0 };
  const rcpt = effectiveRecipient(db, opts.envAdminEmail);
  if (!rcpt.to) return { ...result, skippedReason: rcpt.reason };
  const to = rcpt.to;
  const clock = riyadhClock(now);
  const date = todayInRiyadh(now);
  const views = buildViews(db, settings, now);

  /* 1) reminder digest */
  const items = buildReminders(views, settings, now).filter((i) => itemEnabled(i.type, settings.notifications));
  const seen = await store.existingKeys(items.map((i) => i.dedupe_key));
  const fresh = items.filter((i) => !seen.has(i.dedupe_key));
  result.duplicates = items.length - fresh.length;
  if (fresh.length) {
    const subject = buildReminderDigest(fresh, date).subject;
    const logs: NotificationLog[] = [];
    for (const i of fresh) {
      const row = mkLog({ type: i.type, recipient: to, dedupe_key: i.dedupe_key, equipment_id: i.equipment_id, subject });
      if (await store.insert(row)) logs.push(row);
      else result.duplicates++;
    }
    if (logs.length) {
      const sentItems = fresh.filter((i) => logs.some((l) => l.dedupe_key === i.dedupe_key));
      const mail = buildReminderDigest(sentItems, date);
      const r = await deliver(mailer, store, { to, ...mail }, logs, now);
      result.digestItems = logs.length;
      (r.ok ? result.sent : result.failed).push(`digest:${logs.length}`);
    }
  }

  /* 2) reports — each guarded by its own dedupe key */
  const report = async (key: string, type: string, mail: ReportEmail, attachments?: MailMessage['attachments']) => {
    const row = mkLog({ type, recipient: to, dedupe_key: key, subject: mail.subject });
    if (!(await store.insert(row))) {
      result.duplicates++;
      return;
    }
    const r = await deliver(mailer, store, { to, ...mail, attachments }, [row], now);
    (r.ok ? result.sent : result.failed).push(type);
  };
  if (settings.notifications.daily_report) await report(`daily_report:${date}`, 'daily_report', buildDailyReport(views, date, 'daily'));
  if (settings.notifications.weekly_report && clock.weekday === 0) await report(`weekly_report:${isoWeekKey(date)}`, 'weekly_report', buildDailyReport(views, date, 'weekly'));
  if (settings.notifications.monthly_report && clock.day === 1) {
    const mail = buildDailyReport(views, date, 'monthly');
    await report(`monthly_report:${date.slice(0, 7)}`, 'monthly_report', mail, [{ filename: `fleet-report-${date.slice(0, 7)}.xlsx`, content: reportAttachment(db, now), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }]);
  }
  return result;
}

/** Retries failed deliveries (max attempts), rebuilding content from current data; obsolete reminders are skipped, not resent. */
export async function retryFailed(opts: { db: Db; store: LogStore; mailer: Mailer; now: Date; envAdminEmail?: string }): Promise<{ retried: number; sent: number; skipped: number; failed: number }> {
  const { db, store, mailer, now } = opts;
  const out = { retried: 0, sent: 0, skipped: 0, failed: 0 };
  const rcpt = effectiveRecipient(db, opts.envAdminEmail);
  const failed = (await store.failedDue(now)).filter((l) => l.attempts < MAX_ATTEMPTS);
  if (!failed.length) return out;
  if (!rcpt.to) {
    for (const l of failed) await store.update(l.id, { status: 'skipped', error: `retry skipped: ${rcpt.reason}` });
    out.skipped = failed.length;
    return out;
  }
  const settings = resolveSettings(db.system_settings);
  const views = buildViews(db, settings, now);
  const date = todayInRiyadh(now);
  const current = new Map(buildReminders(views, settings, now).map((i) => [i.dedupe_key, i]));
  const reminderLogs = failed.filter((l) => current.has(l.dedupe_key));
  const reportLogs = failed.filter((l) => /^(daily|weekly|monthly)_report:/.test(l.dedupe_key));
  const rest = failed.filter((l) => !reminderLogs.includes(l) && !reportLogs.includes(l));
  for (const l of rest) {
    await store.update(l.id, { status: 'skipped', error: 'no longer due or not retryable' });
    out.skipped++;
  }
  if (reminderLogs.length) {
    out.retried += reminderLogs.length;
    const mail = buildReminderDigest(reminderLogs.map((l) => current.get(l.dedupe_key)!), date);
    const r = await deliver(mailer, store, { to: rcpt.to, ...mail }, reminderLogs, now);
    if (r.ok) out.sent += reminderLogs.length;
    else out.failed += reminderLogs.length;
  }
  for (const l of reportLogs) {
    out.retried++;
    const kind = l.dedupe_key.startsWith('weekly') ? 'weekly' : l.dedupe_key.startsWith('monthly') ? 'monthly' : 'daily';
    const mail = buildDailyReport(views, date, kind);
    const att = kind === 'monthly' ? [{ filename: `fleet-report-${date.slice(0, 7)}.xlsx`, content: reportAttachment(db, now), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }] : undefined;
    const r = await deliver(mailer, store, { to: rcpt.to, ...mail, attachments: att }, [l], now);
    if (r.ok) out.sent++;
    else out.failed++;
  }
  return out;
}

/** Supabase-backed log store. */
export function supabaseLogStore(sb: import('@supabase/supabase-js').SupabaseClient): LogStore {
  return {
    async existingKeys(keys) {
      const out = new Set<string>();
      for (let i = 0; i < keys.length; i += 100) {
        const { data, error } = await sb.from('notification_logs').select('dedupe_key').in('dedupe_key', keys.slice(i, i + 100));
        if (error) throw new Error(error.message);
        for (const r of data ?? []) out.add(r.dedupe_key);
      }
      return out;
    },
    async insert(row) {
      const { error } = await sb.from('notification_logs').insert(row);
      if (error) {
        if (error.code === '23505') return false;
        throw new Error(error.message);
      }
      return true;
    },
    async update(id, patch) {
      const { error } = await sb.from('notification_logs').update(patch).eq('id', id);
      if (error) throw new Error(error.message);
    },
    async failedDue(now) {
      const { data, error } = await sb.from('notification_logs').select('*').eq('status', 'failed').lte('next_retry_at', now.toISOString()).limit(200);
      if (error) throw new Error(error.message);
      return (data ?? []) as NotificationLog[];
    },
  };
}

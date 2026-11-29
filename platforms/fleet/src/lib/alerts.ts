import type { Db, Iso, Uuid, Ymd } from '../data/types';
import { ageHours, diffDays, todayInRiyadh } from './dates';
import type { EquipmentView } from './readiness';
import type { FleetSettings } from './settings';

export type AlertSeverity = 'critical' | 'warning' | 'info';
export type AlertType =
  | 'tuv_expired'
  | 'tuv_expiring'
  | 'tuv_no_record'
  | 'tuv_unverified'
  | 'cert_not_attached'
  | 'maintenance_overdue'
  | 'maintenance_due'
  | 'inspection_overdue'
  | 'inspection_due'
  | 'safety_open'
  | 'location_stale'
  | 'daily_not_updated'
  | 'request_unanswered'
  | 'approval_pending'
  | 'license_expiring'
  | 'not_ready';

export interface Alert {
  /** Stable key (type + subject [+ date]) — used for de-duplication. */
  id: string;
  type: AlertType;
  severity: AlertSeverity;
  equipment_id?: Uuid;
  driver_id?: Uuid;
  np?: string;
  params: Record<string, string | number>;
  due?: Ymd | null;
}

export function buildAlerts(db: Db, views: EquipmentView[], settings: FleetSettings, now: Date = new Date()): Alert[] {
  const today = todayInRiyadh(now);
  const out: Alert[] = [];
  const push = (a: Alert) => out.push(a);

  for (const v of views) {
    const { e, tuv } = v;
    const base = { equipment_id: e.id, np: e.np_number };
    if (tuv.status === 'expired') push({ ...base, id: `tuv_expired:${e.id}:${tuv.expiry}`, type: 'tuv_expired', severity: 'critical', params: { days: Math.abs(tuv.days!), expiry: tuv.expiry! }, due: tuv.expiry });
    else if (tuv.status === 'expiring_soon') push({ ...base, id: `tuv_expiring:${e.id}:${tuv.expiry}`, type: 'tuv_expiring', severity: tuv.days! <= 30 ? 'critical' : 'warning', params: { days: tuv.days!, expiry: tuv.expiry! }, due: tuv.expiry });
    else if (tuv.status === 'no_record') push({ ...base, id: `tuv_no_record:${e.id}`, type: 'tuv_no_record', severity: 'critical', params: {} });
    if (tuv.status !== 'no_record' && tuv.needsVerification) push({ ...base, id: `tuv_unverified:${e.id}:${tuv.expiry}`, type: 'tuv_unverified', severity: 'info', params: {} });
    if (tuv.status !== 'no_record' && !tuv.hasAttachment) push({ ...base, id: `cert_not_attached:${e.id}`, type: 'cert_not_attached', severity: 'info', params: {} });

    if (v.maintenance.status === 'overdue') push({ ...base, id: `maintenance_overdue:${e.id}:${v.maintenance.next}`, type: 'maintenance_overdue', severity: 'critical', params: { date: v.maintenance.next ?? '' }, due: v.maintenance.next });
    else if (v.maintenance.status === 'due_soon') push({ ...base, id: `maintenance_due:${e.id}:${v.maintenance.next}`, type: 'maintenance_due', severity: 'warning', params: { date: v.maintenance.next ?? '' }, due: v.maintenance.next });
    if (v.inspection.status === 'overdue') push({ ...base, id: `inspection_overdue:${e.id}:${v.inspection.next}`, type: 'inspection_overdue', severity: 'critical', params: { date: v.inspection.next ?? '' }, due: v.inspection.next });
    else if (v.inspection.status === 'due_soon') push({ ...base, id: `inspection_due:${e.id}:${v.inspection.next}`, type: 'inspection_due', severity: 'warning', params: { date: v.inspection.next ?? '' }, due: v.inspection.next });
    for (const s of v.openSafety) push({ ...base, id: `safety_open:${s.id}`, type: 'safety_open', severity: s.severity === 'critical' ? 'critical' : 'warning', params: { severity: s.severity, description: s.description } });

    if (e.assigned_driver_id && v.location.freshness === 'stale') push({ ...base, driver_id: e.assigned_driver_id, id: `location_stale:${e.id}:${today}`, type: 'location_stale', severity: 'warning', params: { hours: Math.floor(v.location.ageHours ?? 0) } });
    if (!v.updatedToday && ['working', 'available', 'standby', 'unknown'].includes(e.operational_status) === true && e.assigned_driver_id) {
      push({ ...base, driver_id: e.assigned_driver_id, id: `daily_not_updated:${e.id}:${today}`, type: 'daily_not_updated', severity: 'info', params: {} });
    }
    if (v.readiness.level === 'blocked' && ['available', 'working', 'standby'].includes(e.operational_status)) {
      push({ ...base, id: `not_ready:${e.id}`, type: 'not_ready', severity: 'critical', params: { codes: v.readiness.flags.filter((f) => f.severity === 'block').map((f) => f.code).join(',') } });
    }
  }

  for (const m of db.whatsapp_messages) {
    if (m.direction === 'outbound' && !m.response && m.delivery_status !== 'failed' && m.linked_action && ageHours(m.sent_at, now)! > settings.unanswered_request_hours) {
      push({ id: `request_unanswered:${m.id}`, type: 'request_unanswered', severity: 'warning', equipment_id: m.equipment_id ?? undefined, driver_id: m.driver_id ?? undefined, params: { hours: Math.floor(ageHours(m.sent_at, now)!), purpose: m.purpose ?? m.message_type } });
    }
  }
  for (const a of db.pending_approvals) {
    if (a.status === 'requires_supervisor_review' || a.status === 'driver_confirmed') {
      push({ id: `approval_pending:${a.id}`, type: 'approval_pending', severity: 'warning', equipment_id: a.equipment_id ?? undefined, driver_id: a.driver_id ?? undefined, params: { kind: a.type } });
    }
  }
  for (const d of [...db.drivers, ...db.operators]) {
    if (d.license_expiry && d.active) {
      const days = diffDays(today, d.license_expiry);
      if (days <= settings.license_warning_days) push({ id: `license_expiring:${d.id}:${d.license_expiry}`, type: 'license_expiring', severity: days < 0 ? 'critical' : 'warning', driver_id: d.id, params: { name: d.full_name, days, expiry: d.license_expiry }, due: d.license_expiry });
    }
  }

  const rank: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/* ------------------------------------------------------------------ e-mail reminder scheduling */

export interface ReminderItem {
  dedupe_key: string;
  type: 'tuv_expiry' | 'tuv_expired' | 'missing_documents' | 'maintenance' | 'inspection' | 'driver_update' | 'safety';
  equipment_id: Uuid;
  np: string;
  description: string;
  detail: string;
  severity: AlertSeverity;
  offset?: number;
  expiry?: Ymd | null;
  days?: number | null;
}

/** ISO week label (Riyadh calendar) used to repeat "expired" reminders weekly. */
export function isoWeekKey(date: Ymd): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/**
 * Decides which reminders are due today. Only the tightest threshold already reached is considered
 * (an item with 20 days left gets the "30 days" reminder, not 90/60/30 at once), and every item carries a
 * dedupe key so re-running the scheduler can never send the same reminder twice.
 */
export function buildReminders(views: EquipmentView[], settings: FleetSettings, now: Date = new Date()): ReminderItem[] {
  const today = todayInRiyadh(now);
  const offsets = [...settings.reminder_days].sort((a, b) => a - b);
  const items: ReminderItem[] = [];
  for (const v of views) {
    const { e, tuv } = v;
    const base = { equipment_id: e.id, np: e.np_number, description: e.description };
    if (tuv.days !== null && tuv.days >= 0) {
      const offset = offsets.find((o) => tuv.days! <= o);
      if (offset !== undefined) {
        items.push({ ...base, dedupe_key: `tuv_expiry:${e.id}:${tuv.expiry}:${offset}`, type: 'tuv_expiry', severity: offset <= 30 ? 'critical' : 'warning', offset, expiry: tuv.expiry, days: tuv.days, detail: `TUV ${tuv.expiry} (${tuv.days}d)` });
      }
    } else if (tuv.status === 'expired') {
      items.push({ ...base, dedupe_key: `tuv_expired:${e.id}:${tuv.expiry}:${isoWeekKey(today)}`, type: 'tuv_expired', severity: 'critical', expiry: tuv.expiry, days: tuv.days, detail: `TUV ${tuv.expiry} (${Math.abs(tuv.days!)}d overdue)` });
    }
    if (tuv.status === 'no_record') items.push({ ...base, dedupe_key: `missing_documents:no_record:${e.id}:${isoWeekKey(today)}`, type: 'missing_documents', severity: 'critical', detail: 'No TUV record' });
    else if (!tuv.hasAttachment) items.push({ ...base, dedupe_key: `missing_documents:no_file:${e.id}:${isoWeekKey(today)}`, type: 'missing_documents', severity: 'info', detail: 'Certificate file not attached' });
    if (v.maintenance.status === 'overdue' || v.maintenance.status === 'due_soon') items.push({ ...base, dedupe_key: `maintenance:${e.id}:${v.maintenance.next}:${v.maintenance.status}:${isoWeekKey(today)}`, type: 'maintenance', severity: v.maintenance.status === 'overdue' ? 'critical' : 'warning', detail: `Maintenance ${v.maintenance.next} (${v.maintenance.status})` });
    if (v.inspection.status === 'overdue' || v.inspection.status === 'due_soon') items.push({ ...base, dedupe_key: `inspection:${e.id}:${v.inspection.next}:${v.inspection.status}:${isoWeekKey(today)}`, type: 'inspection', severity: v.inspection.status === 'overdue' ? 'critical' : 'warning', detail: `Inspection ${v.inspection.next} (${v.inspection.status})` });
    for (const s of v.openSafety) items.push({ ...base, dedupe_key: `safety:${s.id}:${isoWeekKey(today)}`, type: 'safety', severity: s.severity === 'critical' ? 'critical' : 'warning', detail: `Open safety issue (${s.severity}): ${s.description}` });
    if (e.assigned_driver_id && !v.updatedToday && v.location.freshness === 'stale') items.push({ ...base, dedupe_key: `driver_update:${e.id}:${today}`, type: 'driver_update', severity: 'info', detail: 'Location stale / no update today' });
  }
  return items;
}

export type { Iso };

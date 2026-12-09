import type { SystemSetting } from '../data/types';

/** Operational thresholds. Every value is editable from Settings and stored in `system_settings`. */
export interface FleetSettings {
  /** Countdown colour bands (days remaining). green: > greenAbove, yellow: > yellowAbove, orange: > orangeAbove, red: 0..orangeAbove, dark red: expired */
  tuv_bands: { greenAbove: number; yellowAbove: number; orangeAbove: number };
  /** Certificates expiring within this many days are "Expiring Soon". */
  expiring_soon_days: number;
  /** E-mail reminder offsets in days before expiry (0 = on the day, negative = overdue handled separately). */
  reminder_days: number[];
  /** A reported location counts as "Updated Recently" for this many hours. */
  location_recent_hours: number;
  /** Open requests unanswered after this many hours trigger a follow-up alert. */
  unanswered_request_hours: number;
  /** Location records are deleted after this many days (retention policy). */
  location_retention_days: number;
  /** WhatsApp message content is deleted after this many days. */
  message_retention_days: number;
  /** Periodic inspection / maintenance is "due soon" within this many days. */
  due_soon_days: number;
  /** Driver licence expiry warning window. */
  license_warning_days: number;
  admin_alert_email: string;
  admin_alert_email_verified: boolean;
  notifications: {
    email_enabled: boolean;
    whatsapp_enabled: boolean;
    daily_report: boolean;
    weekly_report: boolean;
    monthly_report: boolean;
    tuv_expiry: boolean;
    missing_documents: boolean;
    maintenance: boolean;
    driver_updates: boolean;
  };
  policy_version: string;
  sharepoint_enabled: boolean;
}

export const DEFAULT_SETTINGS: FleetSettings = {
  tuv_bands: { greenAbove: 90, yellowAbove: 60, orangeAbove: 30 },
  expiring_soon_days: 90,
  reminder_days: [90, 60, 30, 15, 7, 1, 0],
  location_recent_hours: 8,
  unanswered_request_hours: 4,
  location_retention_days: 90,
  message_retention_days: 180,
  due_soon_days: 30,
  license_warning_days: 60,
  admin_alert_email: '',
  admin_alert_email_verified: false,
  notifications: {
    email_enabled: false,
    whatsapp_enabled: false,
    daily_report: true,
    weekly_report: true,
    monthly_report: false,
    tuv_expiry: true,
    missing_documents: true,
    maintenance: true,
    driver_updates: true,
  },
  policy_version: '2026-11',
  sharepoint_enabled: false,
};

export const SETTINGS_KEY = 'fleet_settings';

export function resolveSettings(rows: SystemSetting[]): FleetSettings {
  const row = rows.find((r) => r.id === SETTINGS_KEY);
  const v = (row?.value ?? {}) as Partial<FleetSettings>;
  return {
    ...DEFAULT_SETTINGS,
    ...v,
    tuv_bands: { ...DEFAULT_SETTINGS.tuv_bands, ...(v.tuv_bands ?? {}) },
    notifications: { ...DEFAULT_SETTINGS.notifications, ...(v.notifications ?? {}) },
    reminder_days: Array.isArray(v.reminder_days) && v.reminder_days.length ? v.reminder_days : DEFAULT_SETTINGS.reminder_days,
  };
}

/** Strict e-mail format check used before enabling e-mail delivery (ADMIN_ALERT_EMAIL). */
export function isValidEmail(value: string): boolean {
  const v = value.trim();
  if (v.length > 254) return false;
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/.test(v);
}

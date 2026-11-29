import type { DataQualityStatus, TuvCertificate, VerificationStatus, Ymd } from '../data/types';
import { diffDays, isValidYmd, toYmd } from './dates';
import type { FleetSettings } from './settings';

/* ------------------------------------------------------------------ *
 * 1. Parsing the "DATE OF EXPIRATION" cell
 * ------------------------------------------------------------------ */

export interface ParsedExpiry {
  date: Ymd | null;
  quality: DataQualityStatus;
  note?: string;
}

const NO_RECORD_RE = /^\s*no\s*record\b/i;
const DASH_ONLY_RE = /^[\s\-–—_.]*$/;

/**
 * Converts source text like "TUV VALID TILL, 14-09-2027" (or "23.03.2025") to an ISO date.
 * Day-first (dd-mm-yyyy) is the convention used by the source file. Nothing is guessed:
 * text without a recognisable date never becomes a valid certificate.
 */
export function parseExpiryText(raw: unknown): ParsedExpiry {
  if (raw === null || raw === undefined) return { date: null, quality: 'missing_date', note: 'empty cell' };
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return { date: toYmd(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate()), quality: 'valid_date' };
  }
  const text = String(raw).trim();
  if (NO_RECORD_RE.test(text)) return { date: null, quality: 'no_record', note: 'source states NO RECORD' };
  if (DASH_ONLY_RE.test(text)) return { date: null, quality: 'missing_date', note: 'no date in source cell' };

  // ISO first: 2027-09-14
  const iso = text.match(/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/);
  if (iso) {
    const [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    if (isValidYmd(y, m, d)) return { date: toYmd(y, m, d), quality: 'valid_date' };
  }
  // day-first: 14-09-2027, 14.09.2027, 14/09/2027
  const dmy = text.match(/(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)/);
  if (dmy) {
    const [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
    if (isValidYmd(y, m, d)) return { date: toYmd(y, m, d), quality: 'valid_date' };
    return { date: null, quality: 'unparseable_date', note: `invalid calendar date "${dmy[0]}"` };
  }
  return { date: null, quality: 'unparseable_date', note: `no recognisable date in "${text}"` };
}

/* ------------------------------------------------------------------ *
 * 2. Expiry status, countdown bands
 * ------------------------------------------------------------------ */

export type TuvExpiryStatus = 'valid' | 'expiring_soon' | 'expired' | 'no_record';
export type CountdownBand = 'green' | 'yellow' | 'orange' | 'red' | 'darkred' | 'gray';

export function daysRemaining(expiry: Ymd | null | undefined, today: Ymd): number | null {
  if (!expiry) return null;
  return diffDays(today, expiry);
}

/** Green >90, yellow 61–90, orange 31–60, red 0–30, dark red expired, gray no date. Boundaries are configurable. */
export function countdownBand(days: number | null, bands: FleetSettings['tuv_bands']): CountdownBand {
  if (days === null) return 'gray';
  if (days < 0) return 'darkred';
  if (days > bands.greenAbove) return 'green';
  if (days > bands.yellowAbove) return 'yellow';
  if (days > bands.orangeAbove) return 'orange';
  return 'red';
}

export function tuvExpiryStatus(days: number | null, settings: Pick<FleetSettings, 'expiring_soon_days'>): TuvExpiryStatus {
  if (days === null) return 'no_record';
  if (days < 0) return 'expired';
  if (days <= settings.expiring_soon_days) return 'expiring_soon';
  return 'valid';
}

/** The certificate that currently governs an item: flagged current, otherwise the latest known expiry. */
export function pickCurrentCertificate(certs: TuvCertificate[]): TuvCertificate | null {
  if (certs.length === 0) return null;
  const flagged = certs.filter((c) => c.is_current);
  const pool = flagged.length ? flagged : certs;
  return [...pool].sort((a, b) => (b.parsed_expiry_date ?? '').localeCompare(a.parsed_expiry_date ?? ''))[0];
}

export interface TuvInfo {
  cert: TuvCertificate | null;
  expiry: Ymd | null;
  days: number | null;
  status: TuvExpiryStatus;
  band: CountdownBand;
  verification: VerificationStatus | 'none';
  /** There is a date or document, but nobody authorised has verified it against the original certificate. */
  needsVerification: boolean;
  hasAttachment: boolean;
  dataQuality: DataQualityStatus | 'no_certificate';
}

export function buildTuvInfo(
  certs: TuvCertificate[],
  settings: FleetSettings,
  today: Ymd,
  hasAttachment = false,
): TuvInfo {
  const cert = pickCurrentCertificate(certs);
  const expiry = cert?.parsed_expiry_date ?? null;
  const days = daysRemaining(expiry, today);
  const verification: TuvInfo['verification'] = cert ? cert.verification_status : 'none';
  const hasData = expiry !== null || hasAttachment;
  return {
    cert,
    expiry,
    days,
    status: tuvExpiryStatus(days, settings),
    band: countdownBand(days, settings.tuv_bands),
    verification,
    needsVerification: hasData && verification !== 'verified_by_reviewer',
    hasAttachment,
    dataQuality: cert ? cert.data_quality_status : 'no_certificate',
  };
}

/** Required-action text key for a certificate (used by the inspection dashboard). */
export function requiredActionKey(info: TuvInfo): string {
  if (info.status === 'expired') return 'action.renew_expired';
  if (info.status === 'no_record') return 'action.obtain_certificate';
  if (info.verification === 'verification_failed') return 'action.reverify';
  if (info.status === 'expiring_soon') return 'action.schedule_inspection';
  if (info.needsVerification) return 'action.verify_certificate';
  return 'action.none';
}

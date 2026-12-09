import { describe, expect, it } from 'vitest';
import { buildViews, computeKpis } from '../src/lib/readiness';
import { todayInRiyadh } from '../src/lib/dates';
import { parseExpiryText, countdownBand, tuvExpiryStatus, daysRemaining } from '../src/lib/tuv';
import { importTuv, loadTuvWorkbook, REF_NOW, SETTINGS } from './fixtures';

describe('Excel validation — TUV AUSTRIA.xlsx', () => {
  const { plan, db } = importTuv();

  it('reads the workbook: one sheet, title row, 17 data rows', () => {
    const wb = loadTuvWorkbook();
    expect(wb.sheets.map((s) => s.name)).toEqual(['Sheet1']);
    expect(plan.title).toBe('TUV AUSTRIA, NAJRAN SCECO. PROJECT');
    expect(plan.counts.total).toBe(17);
    expect(plan.counts.add).toBe(17);
    expect(plan.counts.error).toBe(0);
  });

  it('imports 17 equipment records keyed by NP# (text), preserving leading zeros', () => {
    expect(db.equipment).toHaveLength(17);
    const nps = db.equipment.map((e) => e.np_number);
    expect(nps).toContain('0880');
    expect(nps).toContain('0887');
    expect(nps.every((n) => typeof n === 'string')).toBe(true);
    expect(new Set(nps).size).toBe(17);
  });

  it('does not treat SL# as unique and reports the duplicate', () => {
    expect(plan.duplicateSl).toEqual(['02']);
    const dup = db.equipment.filter((e) => e.sl_number === '02');
    expect(dup.map((e) => e.np_number).sort()).toEqual(['1174', '1339']);
    expect(dup.every((e) => e.quality_notes?.some((n) => n.includes('SL# 02')))).toBe(true);
  });

  it('keeps provenance: source file, source row, import date, original text, raw row', () => {
    const e = db.equipment.find((x) => x.np_number === '0880')!;
    expect(e.source_file).toBe('TUV AUSTRIA.xlsx');
    expect(e.source_row).toBe(7);
    expect(e.import_date).toBeTruthy();
    expect(e.source_raw).toMatchObject({ 'NP#': '0880', 'DESCRIPTION': 'Isuzu Bucket Truck' });
    const c = db.tuv_certificates.find((x) => x.equipment_id === e.id)!;
    expect(c.original_expiry_text).toBe('TUV VALID TILL, 16-03-2027');
    expect(c.parsed_expiry_date).toBe('2027-03-16');
    expect(c.source_row).toBe(7);
    expect(c.data_quality_status).toBe('valid_date');
  });

  it('classifies at the reference date: 14 future, 1 expired, 2 without a valid date', () => {
    expect(todayInRiyadh(REF_NOW)).toBe('2026-11-29');
    const views = buildViews(db, SETTINGS, REF_NOW);
    const k = computeKpis(views);
    expect(k.total).toBe(17);
    expect(k.tuvValid).toBe(14);
    expect(k.tuvExpired).toBe(1);
    expect(k.noRecord).toBe(2);
    const expired = views.find((v) => v.tuv.status === 'expired')!;
    expect(expired.e.np_number).toBe('1339');
    expect(expired.tuv.days).toBeLessThan(0);
    expect(expired.tuv.band).toBe('darkred');
    const missing = views.filter((v) => v.tuv.status === 'no_record').map((v) => v.e.np_number).sort();
    expect(missing).toEqual(['1118', '1251']);
  });

  it('computes days remaining dynamically (not stored)', () => {
    const v = buildViews(db, SETTINGS, REF_NOW).find((x) => x.e.np_number === '1172')!;
    expect(v.tuv.days).toBe(289);
    const later = buildViews(db, SETTINGS, new Date('2027-09-14T12:00:00+03:00')).find((x) => x.e.np_number === '1172')!;
    expect(later.tuv.days).toBe(0);
    expect(later.tuv.band).toBe('red');
    const after = buildViews(db, SETTINGS, new Date('2027-09-15T12:00:00+03:00')).find((x) => x.e.np_number === '1172')!;
    expect(after.tuv.status).toBe('expired');
  });

  it('keeps certificate verification separate: everything is "Not Independently Verified"', () => {
    expect(db.tuv_certificates.every((c) => c.verification_status === 'not_independently_verified')).toBe(true);
    const k = computeKpis(buildViews(db, SETTINGS, REF_NOW));
    expect(k.notVerified).toBe(15); // every record with a date (14 future + 1 expired) is unverified
  });

  it('never calls equipment ready just because the TUV date is in the future', () => {
    const views = buildViews(db, SETTINGS, REF_NOW);
    expect(views.every((v) => v.e.operational_status === 'unknown')).toBe(true);
    expect(computeKpis(views).ready).toBe(0);
  });

  it('re-importing the same file is idempotent (no duplicates)', () => {
    const second = importTuv(db, 'batch-2');
    expect(second.plan.counts.add).toBe(0);
    expect(second.plan.counts.unchanged).toBe(17);
    expect(second.db.equipment).toHaveLength(17);
    expect(second.db.tuv_certificates).toHaveLength(17);
  });
});

describe('expiry text parsing', () => {
  it.each([
    ['TUV VALID TILL, 14-09-2027', '2027-09-14', 'valid_date'],
    ['TUV VALID TILL, 23.03.2025', '2025-03-23', 'valid_date'],
    ['valid till 01/12/2026', '2026-12-01', 'valid_date'],
    ['2027-02-28', '2027-02-28', 'valid_date'],
    ['NO RECORD ', null, 'no_record'],
    ['no record', null, 'no_record'],
    ['-', null, 'missing_date'],
    ['', null, 'missing_date'],
    ['TUV VALID TILL, 31-02-2027', null, 'unparseable_date'],
    ['TUV VALID TILL, soon', null, 'unparseable_date'],
  ])('%s', (txt, date, quality) => {
    const p = parseExpiryText(txt);
    expect(p.date).toBe(date);
    expect(p.quality).toBe(quality);
  });
});

describe('countdown bands & thresholds', () => {
  const b = SETTINGS.tuv_bands;
  it.each([
    [null, 'gray'],
    [-1, 'darkred'],
    [0, 'red'],
    [30, 'red'],
    [31, 'orange'],
    [60, 'orange'],
    [61, 'yellow'],
    [90, 'yellow'],
    [91, 'green'],
    [500, 'green'],
  ])('%s days → %s', (d, band) => expect(countdownBand(d as number | null, b)).toBe(band));

  it('thresholds are configurable', () => {
    expect(countdownBand(45, { greenAbove: 120, yellowAbove: 90, orangeAbove: 50 })).toBe('red');
  });
  it('expiring soon window follows the setting', () => {
    expect(tuvExpiryStatus(80, { expiring_soon_days: 90 })).toBe('expiring_soon');
    expect(tuvExpiryStatus(80, { expiring_soon_days: 60 })).toBe('valid');
    expect(tuvExpiryStatus(null, { expiring_soon_days: 90 })).toBe('no_record');
  });
  it('days remaining are computed in whole calendar days', () => {
    expect(daysRemaining('2026-12-29', '2026-11-29')).toBe(30);
    expect(daysRemaining('2026-11-28', '2026-11-29')).toBe(-1);
  });
});

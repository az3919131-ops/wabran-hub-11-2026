import { describe, expect, it } from 'vitest';
import { buildAlerts, buildReminders, isoWeekKey } from '../src/lib/alerts';
import { findConflicts, allConflicts } from '../src/lib/assignments';
import { buildDailyReport } from '../src/lib/emailTemplates';
import { riyadhClock, todayInRiyadh } from '../src/lib/dates';
import { buildViews, evaluateTransition } from '../src/lib/readiness';
import { isValidEmail } from '../src/lib/settings';
import type { EquipmentAssignment } from '../src/data/types';
import { importTuv, REF_NOW, SETTINGS } from './fixtures';

const { db } = importTuv();
const byNp = (np: string) => db.equipment.find((e) => e.np_number === np)!;

describe('readiness rules', () => {
  it('expired TUV blocks operation; a driver cannot self-approve, a manager can via review', () => {
    const e = byNp('1339');
    e.operational_status = 'standby';
    const v = buildViews(db, SETTINGS, REF_NOW).find((x) => x.e.id === e.id)!;
    expect(v.readiness.level).toBe('blocked');
    expect(v.readiness.flags.map((f) => f.code)).toContain('TUV_EXPIRED');
    expect(v.readiness.readyForWork).toBe(false);
    expect(evaluateTransition(v, 'working', 'driver')).toMatchObject({ allowed: true, requiresApproval: true });
    expect(evaluateTransition(v, 'available', 'logistics_manager')).toMatchObject({ allowed: true, requiresApproval: false, reasons: ['TUV_EXPIRED'] });
    e.operational_status = 'unknown';
  });

  it('missing certificate data is never a valid certificate', () => {
    const v = buildViews(db, SETTINGS, REF_NOW).find((x) => x.e.np_number === '1251')!;
    expect(v.tuv.status).toBe('no_record');
    expect(v.readiness.flags.map((f) => f.code)).toContain('TUV_NO_RECORD');
    const dash = buildViews(db, SETTINGS, REF_NOW).find((x) => x.e.np_number === '1118')!;
    expect(dash.tuv.status).toBe('no_record');
    expect(dash.tuv.dataQuality).toBe('missing_date');
  });

  it('valid-looking TUV date + unknown status is not ready; unverified data raises a verification flag', () => {
    const e = byNp('1172');
    const v0 = buildViews(db, SETTINGS, REF_NOW).find((x) => x.e.id === e.id)!;
    expect(v0.readiness.readyForWork).toBe(false);
    expect(v0.readiness.flags.map((f) => f.code)).toContain('INSPECTION_VERIFICATION_REQUIRED');
    e.operational_status = 'available';
    const v1 = buildViews(db, SETTINGS, REF_NOW).find((x) => x.e.id === e.id)!;
    expect(v1.readiness.level).toBe('attention');
    expect(v1.readiness.readyForWork).toBe(true);
    e.operational_status = 'unknown';
  });

  it('open critical safety issue = Safety Hold, nobody can mark ready until closed', () => {
    const e = byNp('1172');
    db.safety_issues.push({ id: 's1', equipment_id: e.id, severity: 'critical', status: 'open', description: 'Brake line leak', reported_at: REF_NOW.toISOString() });
    const v = buildViews(db, SETTINGS, REF_NOW).find((x) => x.e.id === e.id)!;
    expect(v.readiness.flags.map((f) => f.code)).toContain('SAFETY_HOLD');
    for (const role of ['admin', 'logistics_manager', 'fleet_supervisor', 'driver'] as const) {
      expect(evaluateTransition(v, 'available', role)).toMatchObject({ allowed: false });
    }
    expect(evaluateTransition(v, 'out_of_service', 'driver')).toMatchObject({ allowed: true });
    db.safety_issues[0].status = 'closed';
    const v2 = buildViews(db, SETTINGS, REF_NOW).find((x) => x.e.id === e.id)!;
    expect(evaluateTransition(v2, 'available', 'logistics_manager')).toMatchObject({ allowed: true });
    db.safety_issues.length = 0;
  });

  it('equipment under maintenance is not shown as available', () => {
    const e = byNp('1174');
    db.maintenance_records.push({ id: 'm1', equipment_id: e.id, maintenance_type: 'repair', status: 'in_progress', last_date: '2026-11-28', next_date: null });
    e.operational_status = 'available';
    const v = buildViews(db, SETTINGS, REF_NOW).find((x) => x.e.id === e.id)!;
    expect(v.availability).toBe('maintenance');
    expect(v.readiness.readyForWork).toBe(false);
    expect(evaluateTransition(v, 'available', 'admin').allowed).toBe(false);
    db.maintenance_records.length = 0;
    e.operational_status = 'unknown';
  });
});

describe('alerts and reminders', () => {
  it('builds alerts with severities from the register', () => {
    const views = buildViews(db, SETTINGS, REF_NOW);
    const alerts = buildAlerts(db, views, SETTINGS, REF_NOW);
    expect(alerts.filter((a) => a.type === 'tuv_expired')).toHaveLength(1);
    expect(alerts.filter((a) => a.type === 'tuv_no_record')).toHaveLength(2);
    expect(alerts.filter((a) => a.type === 'tuv_expiring')).toHaveLength(0); // earliest expiry is 107 days away
    expect(alerts[0].severity).toBe('critical');
  });

  it('sends only the tightest reached threshold and dedupes by key', () => {
    const later = new Date('2027-02-20T08:00:00+03:00'); // 24 days before 2027-03-16
    const views = buildViews(db, SETTINGS, later);
    const r = buildReminders(views, SETTINGS, later).filter((i) => i.type === 'tuv_expiry' && i.np === '0880');
    expect(r).toHaveLength(1);
    expect(r[0].offset).toBe(30);
    expect(r[0].dedupe_key).toBe(`tuv_expiry:${byNp('0880').id}:2027-03-16:30`);
    const again = buildReminders(views, SETTINGS, later).filter((i) => i.type === 'tuv_expiry' && i.np === '0880');
    expect(again[0].dedupe_key).toBe(r[0].dedupe_key);
  });

  it('weekly key for repeating reminders', () => {
    expect(isoWeekKey('2026-11-29')).toBe('2026-W48');
    expect(isoWeekKey('2026-12-05')).toBe('2026-W49');
  });

  it('reminder offsets are configurable', () => {
    const later = new Date('2027-02-20T08:00:00+03:00');
    const s = { ...SETTINGS, reminder_days: [45] };
    const r = buildReminders(buildViews(db, s, later), s, later).filter((i) => i.type === 'tuv_expiry' && i.np === '0880');
    expect(r[0].offset).toBe(45);
  });
});

describe('saudi time handling', () => {
  it('uses Asia/Riyadh calendar day, not UTC', () => {
    expect(todayInRiyadh(new Date('2026-11-28T21:30:00Z'))).toBe('2026-11-29'); // 00:30 in Riyadh
    expect(todayInRiyadh(new Date('2026-11-29T20:59:00Z'))).toBe('2026-11-29');
    expect(todayInRiyadh(new Date('2026-11-29T21:00:00Z'))).toBe('2026-11-30');
    const c = riyadhClock(new Date('2026-11-29T05:00:00Z'));
    expect(c.hour).toBe(8);
    expect(c.weekday).toBe(0); // Sunday
  });
});

describe('assignments', () => {
  const a = (id: string, eq: string, drv: string | null, s: string, e: string | null, status: EquipmentAssignment['status'] = 'active'): EquipmentAssignment => ({ id, equipment_id: eq, driver_id: drv, start_date: s, end_date: e, status });
  it('detects overlapping assignments of the same equipment', () => {
    const list = [a('1', 'E1', 'D1', '2026-12-01', '2026-12-31')];
    expect(findConflicts(list, a('2', 'E1', 'D2', '2026-12-15', null))).toHaveLength(1);
    expect(findConflicts(list, a('3', 'E1', 'D2', '2027-01-01', null))).toHaveLength(0);
  });
  it('detects the same driver on two machines, ignores cancelled', () => {
    const list = [a('1', 'E1', 'D1', '2026-12-01', null), a('9', 'E3', 'D1', '2026-12-01', null, 'cancelled')];
    expect(findConflicts(list, a('2', 'E2', 'D1', '2026-12-10', '2026-12-12'))).toMatchObject([{ kind: 'driver' }]);
    expect(allConflicts([...list, a('2', 'E2', 'D1', '2026-12-10', '2026-12-12')])).toHaveLength(1);
  });
});

describe('e-mail', () => {
  it('validates the admin address before enabling', () => {
    expect(isValidEmail('admin@example.com')).toBe(true);
    expect(isValidEmail('a@b')).toBe(false);
    expect(isValidEmail('no spaces@x.com')).toBe(false);
    expect(isValidEmail('')).toBe(false);
  });
  it('daily report carries KPIs, actions and signature', () => {
    const r = buildDailyReport(buildViews(db, SETTINGS, REF_NOW), '2026-11-29');
    expect(r.html).toContain('إجمالي المعدات');
    expect(r.html).toContain('Project manager  Eng  Ahmed Zahran');
    expect(r.text).toContain('TUV منتهية: 1');
    expect(r.text).toContain('دون سجل TUV: 2');
  });
});

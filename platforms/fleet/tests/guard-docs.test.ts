import { describe, expect, it } from 'vitest';
import { TABLE_NAMES, type Db } from '../src/data/types';
import { todayInRiyadh } from '../src/lib/dates';
import { buildSlot, checkDocFile, expiryState, expiryText, groupDocs, matchesQuick, sniffMime, summarizeSlots } from '../src/lib/docs';
import { filterForDriver, guardWrite, resolveFleetRole, type Actor, type HubDb } from '../src/lib/guard';
import { buildViews, computeKpis } from '../src/lib/readiness';
import { importTuv, SETTINGS } from './fixtures';

/** Fixed clock required by the brief: 2026-12-10 in Asia/Riyadh. */
const NOW = new Date('2026-12-10T10:00:00+03:00');
const LATE_NIGHT_UTC = new Date('2026-12-09T21:30:00Z'); // already 10 Dec 00:30 in Riyadh

const hub = (db: Db, rev = 1): HubDb => ({ rev, at: NOW.toISOString(), tables: Object.fromEntries(TABLE_NAMES.map((t) => [t, structuredClone(db[t] as unknown[])])) });
const admin: Actor = { email: 'az3919131@gmail.com', role: 'admin' };
const supervisor: Actor = { email: 'sup@x.sa', role: 'fleet_supervisor' };
const hse: Actor = { email: 'hse@x.sa', role: 'hse_inspector' };

function fresh() {
  return importTuv().db;
}

describe('TUV AUSTRIA.xlsx at the fixed clock 2026-12-10 (Asia/Riyadh)', () => {
  it('Riyadh calendar day is used, not UTC', () => {
    expect(todayInRiyadh(NOW)).toBe('2026-12-10');
    expect(todayInRiyadh(LATE_NIGHT_UTC)).toBe('2026-12-10');
  });

  it('17 equipment · 14 future · 1 expired · 2 without a valid date', () => {
    const db = fresh();
    const views = buildViews(db, SETTINGS, NOW);
    expect(views).toHaveLength(17);
    const future = views.filter((v) => v.tuv.days !== null && v.tuv.days >= 0).length;
    const expired = views.filter((v) => v.tuv.status === 'expired').length;
    const noDate = views.filter((v) => v.tuv.expiry === null).length;
    expect([future, expired, noDate]).toEqual([14, 1, 2]);
    expect(views.find((v) => v.tuv.status === 'expired')!.e.np_number).toBe('1339');
    expect(views.filter((v) => v.tuv.expiry === null).map((v) => v.e.np_number).sort()).toEqual(['1118', '1251']);
    const k = computeKpis(views);
    expect(k.total).toBe(17);
  });

  it('NP# keeps leading zeros; SL# duplicates do not merge rows', () => {
    const db = fresh();
    const nps = db.equipment.map((e) => e.np_number);
    expect(nps).toContain('0880');
    expect(nps).toContain('0887');
    expect(new Set(nps).size).toBe(17);
    const sl = db.equipment.map((e) => e.sl_number).filter(Boolean);
    expect(sl.length).toBeGreaterThan(new Set(sl).size); // a duplicated SL# exists and still gives two equipment
  });

  it('re-importing the same file adds nothing', () => {
    const first = fresh();
    const again = importTuv(first, 'batch-2');
    expect(again.db.equipment).toHaveLength(17);
    expect(again.plan.counts.add).toBe(0);
    expect(again.plan.counts.unchanged).toBe(17);
    expect(again.plan.writes.filter((w) => w.table === 'equipment')).toHaveLength(0);
  });

  it('preview separates add / update / conflict; a reviewer-verified date is never silently overwritten', () => {
    const db = fresh();
    const cert = db.tuv_certificates.find((c) => c.is_current && c.parsed_expiry_date && db.equipment.find((e) => e.id === c.equipment_id)!.np_number === '1172')!;
    cert.verification_status = 'verified_by_reviewer';
    cert.parsed_expiry_date = '2028-01-01';
    cert.source_file = 'reviewer';
    const e = db.equipment.find((x) => x.np_number === '0880')!;
    e.description = 'edited in app';
    e.update_source = 'app';
    e.updated_at = '2026-12-09T10:00:00Z';
    e.import_date = '2026-11-29T00:00:00Z';
    db.equipment = db.equipment.filter((x) => x.np_number !== '0887'); // will be re-added
    const { plan } = importTuv(db, 'batch-3');
    const act = (np: string) => plan.rows.find((r) => r.np === np)!.action;
    expect(act('1172')).toBe('conflict');
    expect(act('0880')).toBe('conflict');
    expect(act('0887')).toBe('add');
    expect(plan.counts.conflict).toBe(2);
    expect(plan.writes.some((w) => (w.row as { equipment_id?: string }).equipment_id === cert.equipment_id)).toBe(false);
    expect(plan.heldWrites.length).toBeGreaterThan(0);
  });
});

describe('document boxes (registration / TUV)', () => {
  it('expiry windows: today, ≤7, 8–30, expired, none', () => {
    expect(expiryState(0)).toBe('today');
    expect(expiryText(0)).toBe('ينتهي اليوم');
    expect(expiryState(-1)).toBe('expired');
    expect(expiryState(7)).toBe('d7');
    expect(expiryState(8)).toBe('d30');
    expect(expiryState(30)).toBe('d30');
    expect(expiryState(31)).toBe('valid');
    expect(expiryState(null)).toBe('no_date');
  });

  it('TUV box follows the certificate record; registration box follows its file; missing files are counted', () => {
    const db = fresh();
    const e = db.equipment.find((x) => x.np_number === '0880')!;
    db.equipment_documents.push(
      { id: 'd1', equipment_id: e.id, doc_type: 'registration', file_name: 'old.jpg', mime_type: 'image/jpeg', uploaded_at: '2026-01-01T00:00:00Z', expiry_date: '2026-06-01', archived: true },
      { id: 'd2', equipment_id: e.id, doc_type: 'registration', file_name: 'new.pdf', mime_type: 'application/pdf', uploaded_at: '2026-12-01T00:00:00Z', expiry_date: '2026-12-15' },
    );
    const views = buildViews(db, SETTINGS, NOW);
    const v = views.find((x) => x.e.id === e.id)!;
    const docs = groupDocs(db).get(e.id) ?? [];
    const reg = buildSlot('registration', docs, '2026-12-10', v);
    expect(reg.doc!.id).toBe('d2');
    expect(reg.history.map((d) => d.id)).toEqual(['d2', 'd1']);
    expect(reg.days).toBe(5);
    expect(reg.state).toBe('d7');
    const tuv = buildSlot('tuv_certificate', docs, '2026-12-10', v);
    expect(tuv.hasFile).toBe(false);
    expect(tuv.expiry).toBe(v.tuv.expiry);
    const all = views.map((x) => {
      const d = groupDocs(db).get(x.e.id) ?? [];
      return { registration: buildSlot('registration', d, '2026-12-10', x), tuv_certificate: buildSlot('tuv_certificate', d, '2026-12-10', x) };
    });
    const sum = summarizeSlots(all);
    expect(sum.tuv_certificate.expired).toBe(1);
    expect(sum.tuv_certificate.noDate).toBe(2);
    expect(sum.tuv_certificate.missingFile).toBe(17);
    expect(sum.registration.missingFile).toBe(16);
    expect(all.filter((s) => matchesQuick(s, 'any:expired'))).toHaveLength(1);
    expect(all.filter((s) => matchesQuick(s, 'registration:soon'))).toHaveLength(1);
  });

  it('file checks look at the bytes, not the name', () => {
    expect(sniffMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffMime(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe('application/pdf');
    expect(checkDocFile(10, new TextEncoder().encode('<html>'))).toEqual({ ok: false, error: 'type_not_allowed' });
    expect(checkDocFile(6 * 1024 * 1024, new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toEqual({ ok: false, error: 'too_large' });
    expect(checkDocFile(0, new Uint8Array())).toEqual({ ok: false, error: 'empty_file' });
  });
});

describe('server guard on the shared fleet store', () => {
  it('Safety Hold: open critical observation blocks every route to an operable status', () => {
    const db = fresh();
    const e = db.equipment.find((x) => x.np_number === '1172')!;
    db.safety_issues.push({ id: 's1', equipment_id: e.id, severity: 'critical', status: 'open', description: 'brake fault', reported_at: NOW.toISOString(), reported_by: hse.email });
    const prev = hub(db);
    for (const actor of [admin, supervisor]) {
      const next = hub(db, 2);
      const row = next.tables.equipment.find((x) => (x as { id: string }).id === e.id) as Record<string, unknown>;
      row.operational_status = 'available';
      row.operational_status_at = NOW.toISOString();
      // even with an "approval" record attached
      next.tables.pending_approvals.push({ id: 'ap', type: 'ready_override', equipment_id: e.id, payload: { to: 'available', evidence: 'x' }, status: 'approved', decided_by: actor.email, decided_at: NOW.toISOString(), decision_note: 'x', source: 'bulk' });
      const r = guardWrite(prev, next, actor, NOW);
      expect(r.ok).toBe(false);
      expect(r.errors.map((x) => x.code)).toContain('SAFETY_HOLD');
    }
  });

  it('Safety Hold also holds when the browser copy silently drops or closes the observation', () => {
    const db = fresh();
    const e = db.equipment.find((x) => x.np_number === '1172')!;
    db.safety_issues.push({ id: 's1', equipment_id: e.id, severity: 'critical', status: 'open', description: 'brake', reported_at: NOW.toISOString() });
    const prev = hub(db);
    const dropped = hub(db, 2);
    dropped.tables.safety_issues = [];
    (dropped.tables.equipment.find((x) => (x as { id: string }).id === e.id) as Record<string, unknown>).operational_status = 'working';
    const r1 = guardWrite(prev, dropped, admin, NOW);
    expect(r1.errors.map((x) => x.code)).toEqual(expect.arrayContaining(['SAFETY_DELETE_FORBIDDEN', 'SAFETY_HOLD']));

    const closedBadly = hub(db, 2);
    Object.assign(closedBadly.tables.safety_issues[0] as object, { status: 'closed', closed_by: hse.email, closure_note: 'fixed' });
    const r2 = guardWrite(prev, closedBadly, hse, NOW);
    expect(r2.errors.map((x) => x.code)).toContain('SAFETY_CLOSE_EVIDENCE');

    const closedWell = hub(db, 2);
    Object.assign(closedWell.tables.safety_issues[0] as object, { status: 'closed', closed_by: hse.email, closure_note: 'brakes replaced', closure_evidence: 'WO-778 + photo' });
    const r3 = guardWrite(prev, closedWell, hse, NOW);
    expect(r3.ok).toBe(true);
    // closing lifts the reason but does not make the equipment ready by itself
    const v = buildViews({ ...db, safety_issues: r3.value!.tables.safety_issues as Db['safety_issues'] }, SETTINGS, NOW).find((x) => x.e.id === e.id)!;
    expect(v.readiness.flags.map((f) => f.code)).not.toContain('SAFETY_HOLD');
    expect(v.readiness.readyForWork).toBe(false);
  });

  it('expired TUV → operable only with a documented review (decision, reason, evidence, time) by an authorised role', () => {
    const db = fresh();
    const e = db.equipment.find((x) => x.np_number === '1339')!;
    const prev = hub(db);
    const mk = (approval?: Record<string, unknown>) => {
      const n = hub(db, 2);
      Object.assign(n.tables.equipment.find((x) => (x as { id: string }).id === e.id) as object, { operational_status: 'available', operational_status_at: NOW.toISOString() });
      if (approval) n.tables.pending_approvals.push({ id: 'ap1', type: 'ready_override', equipment_id: e.id, status: 'approved', source: 'manual', decided_at: NOW.toISOString(), ...approval });
      return n;
    };
    expect(guardWrite(prev, mk(), supervisor, NOW).errors.map((x) => x.code)).toContain('REVIEW_RECORD_REQUIRED');
    expect(guardWrite(prev, mk({ decided_by: supervisor.email, decision_note: 'reviewed', payload: { to: 'available' } }), supervisor, NOW).ok).toBe(false);
    expect(guardWrite(prev, mk({ decided_by: supervisor.email, decision_note: 'reviewed', payload: { to: 'available', evidence: 'TUV renewal 4411' } }), supervisor, NOW).ok).toBe(true);
    // a role outside the approvers cannot do it
    expect(guardWrite(prev, mk({ decided_by: 'm@x.sa', decision_note: 'r', payload: { to: 'available', evidence: 'e' } }), { email: 'm@x.sa', role: 'maintenance_engineer' }, NOW).ok).toBe(false);
  });

  it('viewers cannot write; only admins change roles or delete equipment', () => {
    const db = fresh();
    const prev = hub(db);
    expect(guardWrite(prev, hub(db, 2), { email: 'v@x.sa', role: 'viewer' }, NOW).ok).toBe(false);
    const n = hub(db, 2);
    n.tables.users_profiles.push({ id: 'u1', email: 'sup@x.sa', full_name: 'x', role: 'admin', active: true });
    expect(guardWrite(prev, n, supervisor, NOW).errors.map((x) => x.code)).toContain('USERS_ADMIN_ONLY');
    expect(guardWrite(prev, n, admin, NOW).ok).toBe(true);
    const del = hub(db, 2);
    del.tables.equipment = del.tables.equipment.slice(1);
    expect(guardWrite(prev, del, supervisor, NOW).errors.map((x) => x.code)).toContain('EQUIPMENT_DELETE_ADMIN_ONLY');
  });

  it('drivers see only their equipment and can only add field updates for it; approvals are never theirs', () => {
    const db = fresh();
    const [mine, other] = db.equipment;
    db.drivers.push({ id: 'drv1', full_name: 'Driver', duty_status: 'on_duty', active: true });
    mine.assigned_driver_id = 'drv1';
    db.equipment_documents.push({ id: 'o1', equipment_id: other.id, doc_type: 'registration', file_name: 'o.pdf', uploaded_at: NOW.toISOString(), storage_path: 'hub:fleet/x' });
    const prev = hub(db);
    const seen = filterForDriver(prev, 'drv1');
    expect(seen.tables.equipment.map((x) => (x as { id: string }).id)).toEqual([mine.id]);
    expect(seen.tables.equipment_documents).toHaveLength(0);
    expect(seen.tables.audit_logs).toHaveLength(0);

    const drv: Actor = { email: 'd@x.sa', role: 'driver', driver_id: 'drv1' };
    const ok = structuredClone(seen);
    ok.tables.driver_checkins.push({ id: 'c1', driver_id: 'drv1', equipment_id: mine.id, checkin_at: NOW.toISOString(), source: 'web' });
    const r = guardWrite(prev, ok, drv, NOW);
    expect(r.ok).toBe(true);
    expect(r.value!.tables.equipment).toHaveLength(17); // the stored copy is kept whole
    expect(r.value!.tables.driver_checkins).toHaveLength(1);

    const bad = structuredClone(seen);
    bad.tables.pending_approvals.push({ id: 'p', type: 'status_change', equipment_id: mine.id, status: 'approved', payload: {}, source: 'web' });
    bad.tables.driver_checkins.push({ id: 'c2', driver_id: 'drv1', equipment_id: other.id, checkin_at: NOW.toISOString(), source: 'web' });
    const rb = guardWrite(prev, bad, drv, NOW);
    expect(rb.ok).toBe(false);
    expect(rb.errors.every((x) => x.code === 'DRIVER_SCOPE')).toBe(true);
  });

  it('locations without a valid consent are dropped, and withdrawn consent stops collection', () => {
    const db = fresh();
    const e = db.equipment[0];
    db.drivers.push({ id: 'drv1', full_name: 'D', duty_status: 'on_duty', active: true });
    db.location_permissions.push({ id: 'lp', driver_id: 'drv1', granted: true, purpose: 'p', scope: 'until_revoked', channel: 'web', policy_version: '1', retention_days: 90, visible_to: [], granted_at: '2026-12-01T00:00:00Z', revoked_at: '2026-12-05T00:00:00Z' });
    const prev = hub(db);
    const n = hub(db, 2);
    n.tables.equipment_locations.push({ id: 'l1', equipment_id: e.id, driver_id: 'drv1', latitude: 17.5, longitude: 44.2, source: 'whatsapp', reported_at: '2026-12-03T08:00:00Z' });
    n.tables.equipment_locations.push({ id: 'l2', equipment_id: e.id, driver_id: 'drv1', latitude: 17.5, longitude: 44.2, source: 'whatsapp', reported_at: '2026-12-09T08:00:00Z' });
    n.tables.equipment_locations.push({ id: 'l3', equipment_id: e.id, driver_id: null, latitude: 17.5, longitude: 44.2, source: 'manual', reported_at: '2026-12-09T08:00:00Z', expires_at: '2026-12-01T00:00:00Z' });
    const r = guardWrite(prev, n, supervisor, NOW);
    expect(r.ok).toBe(true);
    expect(r.value!.tables.equipment_locations.map((x) => (x as { id: string }).id)).toEqual(['l1']);
    expect(r.dropped).toBe(1);
  });

  it('hub accounts map to fleet roles; a profile cannot grant admin', () => {
    const db = hub(fresh());
    db.tables.users_profiles.push({ id: 'u', email: 'd@x.sa', full_name: 'd', role: 'driver', driver_id: 'drv1', active: true });
    db.tables.users_profiles.push({ id: 'u2', email: 'boss@x.sa', full_name: 'b', role: 'admin', active: true });
    expect(resolveFleetRole({ email: 'AZ3919131@gmail.com', role: 'admin' }, db)).toMatchObject({ role: 'admin', email: 'az3919131@gmail.com' });
    expect(resolveFleetRole({ email: 'd@x.sa', role: 'site_eng', level: 'edit' }, db)).toMatchObject({ role: 'driver', driver_id: 'drv1' });
    expect(resolveFleetRole({ email: 'boss@x.sa', role: 'pm', level: 'edit' }, db).role).toBe('logistics_manager');
    expect(resolveFleetRole({ email: 'x@x.sa', role: 'viewer', level: 'view' }, db).role).toBe('viewer');
  });
});

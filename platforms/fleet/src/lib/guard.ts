/**
 * Server-side guard for the shared fleet store (hub key "fleet_db").
 *
 * Runs inside the hub Netlify Function on EVERY write of the fleet database — whatever page, bulk update,
 * import or integration produced it — and on every read (to limit drivers to their own equipment).
 * Pure functions: the same code is unit-tested here and bundled into the hub function.
 *
 * Rules enforced:
 *  1. Safety Hold — equipment with an open CRITICAL safety observation can never be moved to an operable
 *     state (available / working / standby). An open critical observation cannot be deleted, and is closed
 *     only with who closed it + a closure note + evidence, by a role allowed to manage safety.
 *  2. Expired / missing TUV — moving to an operable state needs a documented review by an authorised role
 *     (pending_approvals row: decision, reason, evidence, time) recorded with the same change. No new bypass.
 *  3. Roles — status changes need update_status; user/role records need an administrator; drivers may only
 *     add field updates (check-ins, documents, requests, locations) for equipment assigned to them.
 *  4. Location consent — a driver-attributed location without a valid consent at that time is dropped
 *     (not stored, not logged). Expired location points (retention) are purged on write.
 *  5. Nothing is deleted by an import: equipment rows can only be removed by an administrator.
 */
import type { Db, Equipment, LocationPermission, OperationalStatus, PendingApproval, Role, SafetyIssue, TableName } from '../data/types';
import { TABLE_NAMES, emptyDb } from '../data/types';
import { can, type Capability } from './permissions';
import { OVERRIDE_ROLES, buildViews, evaluateTransition } from './readiness';
import { resolveSettings } from './settings';

export interface HubDb {
  rev: number;
  at: string;
  by?: string;
  tables: Record<string, unknown[]>;
  tomb?: Record<string, string>;
}

export interface Actor {
  email: string;
  role: Role;
  driver_id?: string | null;
}

export interface GuardResult {
  ok: boolean;
  errors: Array<{ code: string; table?: string; id?: string; np?: string }>;
  /** the value to store when ok (sanitised; for drivers: the stored copy + their allowed changes) */
  value?: HubDb;
  dropped: number;
}

type Row = { id: string; [k: string]: unknown };
const OPERABLE: OperationalStatus[] = ['available', 'working', 'standby'];
const OVERRIDE_WINDOW_MS = 30 * 60_000;

/** Role of a hub account inside the fleet platform. Mirrors AppProvider (hub mode). */
export function resolveFleetRole(hubUser: { email: string; role?: string; level?: string }, db: Pick<HubDb, 'tables'> | null): Actor {
  const email = String(hubUser.email || '').toLowerCase();
  if (hubUser.role === 'admin') return { email, role: 'admin', driver_id: null };
  const profiles = ((db?.tables?.users_profiles ?? []) as Array<{ email?: string; role?: Role; active?: boolean; driver_id?: string | null }>).filter(
    (p) => p.active !== false && String(p.email || '').toLowerCase() === email,
  );
  const p = profiles[0];
  const editable = hubUser.level === 'edit';
  if (p && p.role) {
    if (p.role === 'driver') return { email, role: 'driver', driver_id: p.driver_id ?? null };
    if (p.role === 'admin' && hubUser.role !== 'admin') return { email, role: editable ? 'logistics_manager' : 'viewer', driver_id: null };
    return { email, role: editable ? p.role : 'viewer', driver_id: null };
  }
  return { email, role: editable ? 'fleet_supervisor' : 'viewer', driver_id: null };
}

const rowsOf = (v: HubDb | null | undefined, t: string) => ((v?.tables?.[t] ?? []) as Row[]);
const byId = (rows: Row[]) => new Map(rows.map((r) => [r.id, r]));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function toDb(v: HubDb): Db {
  const d = emptyDb() as unknown as Record<string, unknown[]>;
  for (const t of TABLE_NAMES) d[t] = (v.tables[t] ?? []) as unknown[];
  return d as unknown as Db;
}

/** Equipment ids a driver may see / update. */
export function driverEquipmentIds(v: HubDb | null, driverId: string | null | undefined): Set<string> {
  const out = new Set<string>();
  if (!v || !driverId) return out;
  for (const e of rowsOf(v, 'equipment')) if (e.assigned_driver_id === driverId || e.assigned_operator_id === driverId) out.add(e.id);
  for (const a of rowsOf(v, 'equipment_assignments')) if ((a.driver_id === driverId || a.operator_id === driverId) && a.status === 'active') out.add(String(a.equipment_id));
  return out;
}

/** What a driver receives on read: only their equipment and the rows attached to it. */
export function filterForDriver(v: HubDb, driverId: string | null | undefined): HubDb {
  const ids = driverEquipmentIds(v, driverId);
  const keepEq = (r: Row) => ids.has(String(r.equipment_id ?? ''));
  const out: Record<string, unknown[]> = {};
  for (const t of TABLE_NAMES) {
    const rows = rowsOf(v, t);
    switch (t) {
      case 'equipment':
        out[t] = rows.filter((r) => ids.has(r.id));
        break;
      case 'drivers':
      case 'operators':
        out[t] = rows.filter((r) => r.id === driverId);
        break;
      case 'location_permissions':
      case 'driver_checkins':
        out[t] = rows.filter((r) => r.driver_id === driverId);
        break;
      case 'users_profiles':
        out[t] = rows.filter((r) => r.driver_id === driverId);
        break;
      case 'projects':
      case 'sites':
      case 'equipment_types':
      case 'system_settings':
      case 'inspection_templates':
        out[t] = rows;
        break;
      case 'tuv_certificates':
      case 'inspections':
      case 'maintenance_records':
      case 'safety_issues':
      case 'equipment_documents':
      case 'equipment_status_history':
      case 'equipment_locations':
      case 'daily_equipment_status':
      case 'pending_approvals':
      case 'equipment_assignments':
        out[t] = rows.filter(keepEq);
        break;
      default:
        out[t] = []; // audit, messages, notifications, imports, sharepoint logs, saved filters: not for drivers
    }
  }
  return { ...v, tables: out, tomb: {} };
}

const DRIVER_TABLES: TableName[] = ['driver_checkins', 'equipment_locations', 'equipment_documents', 'pending_approvals', 'daily_equipment_status', 'location_permissions', 'audit_logs', 'safety_issues'];

function validConsent(perms: Row[], driverId: string, at: string): boolean {
  return (perms as unknown as LocationPermission[]).some(
    (p) => p.driver_id === driverId && p.granted && (!p.granted_at || p.granted_at <= at) && (!p.revoked_at || p.revoked_at > at),
  );
}

/**
 * Checks a write. `prev` = stored copy (null on first write), `next` = what the browser sent.
 * Returns the value to store, or the list of violations (nothing is stored then).
 */
export function guardWrite(prev: HubDb | null, next: HubDb, actor: Actor, now: Date = new Date()): GuardResult {
  const errors: GuardResult['errors'] = [];
  let dropped = 0;
  if (!next || typeof next !== 'object' || !next.tables || typeof next.tables !== 'object') return { ok: false, errors: [{ code: 'BAD_PAYLOAD' }], dropped };

  const capOf = (c: Capability) => can(actor.role, c);
  const nowIso = now.toISOString();

  /* ---------- drivers: start from the stored copy and apply only their own allowed rows ---------- */
  let candidate: HubDb;
  if (actor.role === 'driver') {
    const base: HubDb = prev ? structuredClone(prev) : { rev: 0, at: nowIso, tables: {}, tomb: {} };
    const mine = driverEquipmentIds(prev, actor.driver_id);
    for (const t of DRIVER_TABLES) {
      const stored = byId(rowsOf(base, t));
      for (const r of rowsOf(next, t)) {
        const old = stored.get(r.id);
        if (old && same(old, r)) continue;
        const eqOk = r.equipment_id ? mine.has(String(r.equipment_id)) : false;
        const drvOk = r.driver_id ? r.driver_id === actor.driver_id : false;
        let allowed = eqOk || drvOk;
        if (t === 'audit_logs') allowed = !old && r.user_label === actor.email;
        if (t === 'pending_approvals') allowed = allowed && !old && !['approved', 'completed'].includes(String(r.status)); // a driver never approves
        if (t === 'safety_issues') allowed = allowed && !old && r.status === 'open'; // drivers may report, not close
        if (t === 'location_permissions') allowed = drvOk;
        if (t === 'equipment_documents') allowed = allowed && !old;
        if (!allowed) {
          errors.push({ code: 'DRIVER_SCOPE', table: t, id: r.id });
          continue;
        }
        stored.set(r.id, r);
      }
      base.tables[t] = [...stored.values()];
    }
    // a driver can change the working status of their own equipment (never to an operable state over a block — checked below)
    const eqStored = byId(rowsOf(base, 'equipment'));
    for (const e of rowsOf(next, 'equipment')) {
      const old = eqStored.get(e.id);
      if (!old || same(old, e)) continue;
      if (!mine.has(e.id)) {
        errors.push({ code: 'DRIVER_SCOPE', table: 'equipment', id: e.id });
        continue;
      }
      const allowedKeys = new Set(['operational_status', 'operational_status_at', 'last_activity_at', 'odometer', 'engine_hours', 'updated_at', 'updated_by', 'update_source', 'version']);
      const changed = Object.keys({ ...old, ...e }).filter((k) => !same(old[k], e[k]));
      if (changed.some((k) => !allowedKeys.has(k))) {
        errors.push({ code: 'DRIVER_SCOPE', table: 'equipment', id: e.id });
        continue;
      }
      eqStored.set(e.id, e);
    }
    base.tables.equipment = [...eqStored.values()];
    base.rev = next.rev;
    base.at = next.at;
    base.by = actor.email;
    candidate = base;
  } else {
    candidate = structuredClone(next);
    if (actor.role === 'viewer') errors.push({ code: 'READ_ONLY' });
  }

  /* ---------- user & role records: administrators only ---------- */
  if (actor.role !== 'admin') {
    const before = byId(rowsOf(prev, 'users_profiles'));
    const after = rowsOf(candidate, 'users_profiles');
    const changed = after.some((r) => !same(before.get(r.id), r)) || (prev ? rowsOf(prev, 'users_profiles').length !== after.length : false);
    if (changed) {
      if (actor.role === 'driver') candidate.tables.users_profiles = rowsOf(prev, 'users_profiles');
      else errors.push({ code: 'USERS_ADMIN_ONLY', table: 'users_profiles' });
    }
  }

  /* ---------- nothing disappears silently: equipment only removed by an administrator ---------- */
  if (prev && actor.role !== 'driver') {
    const kept = new Set(rowsOf(candidate, 'equipment').map((r) => r.id));
    const gone = rowsOf(prev, 'equipment').filter((r) => !kept.has(r.id));
    if (gone.length && actor.role !== 'admin') for (const g of gone) errors.push({ code: 'EQUIPMENT_DELETE_ADMIN_ONLY', table: 'equipment', id: g.id, np: String(g.np_number ?? '') });
  }

  /* ---------- safety observations ---------- */
  const prevSafety = byId(rowsOf(prev, 'safety_issues'));
  const nextSafety = byId(rowsOf(candidate, 'safety_issues'));
  for (const [id, old] of prevSafety) {
    const cur = nextSafety.get(id);
    const oldS = old as unknown as SafetyIssue;
    if (!cur) {
      if (oldS.status === 'open') {
        errors.push({ code: 'SAFETY_DELETE_FORBIDDEN', table: 'safety_issues', id });
        nextSafety.set(id, old); // keep it: an open observation never vanishes
      }
      continue;
    }
    const curS = cur as unknown as SafetyIssue;
    if (oldS.status === 'open' && curS.status === 'closed') {
      if (!capOf('manage_safety')) errors.push({ code: 'SAFETY_CLOSE_ROLE', table: 'safety_issues', id });
      if (String(curS.closed_by ?? '').toLowerCase() !== actor.email) errors.push({ code: 'SAFETY_CLOSE_WHO', table: 'safety_issues', id });
      if (!String(curS.closure_note ?? '').trim()) errors.push({ code: 'SAFETY_CLOSE_NOTE', table: 'safety_issues', id });
      if (!String(curS.closure_evidence ?? '').trim()) errors.push({ code: 'SAFETY_CLOSE_EVIDENCE', table: 'safety_issues', id });
    }
    if (oldS.status === 'open' && oldS.severity === 'critical' && curS.status === 'open' && curS.severity !== 'critical' && !capOf('manage_safety')) {
      errors.push({ code: 'SAFETY_DOWNGRADE_ROLE', table: 'safety_issues', id });
    }
  }
  for (const [id, cur] of nextSafety) {
    if (prevSafety.has(id)) continue;
    const s = cur as unknown as SafetyIssue;
    if (!String(s.reported_by ?? '').trim()) (cur as Row).reported_by = actor.email; // record who opened it
    if (s.status === 'closed') errors.push({ code: 'SAFETY_NEW_CLOSED', table: 'safety_issues', id });
  }
  candidate.tables.safety_issues = [...nextSafety.values()];

  /* ---------- locations: consent + retention ---------- */
  const perms = rowsOf(candidate, 'location_permissions');
  const prevLoc = byId(rowsOf(prev, 'equipment_locations'));
  candidate.tables.equipment_locations = rowsOf(candidate, 'equipment_locations').filter((l) => {
    if (l.expires_at && String(l.expires_at) < nowIso) return false; // retention
    if (prevLoc.has(l.id)) return true;
    if (l.driver_id && !validConsent(perms, String(l.driver_id), String(l.reported_at ?? nowIso))) {
      dropped++;
      return false; // dropped silently: never stored, never logged
    }
    return true;
  });

  /* ---------- documents: type ---------- */
  const prevDocs = byId(rowsOf(prev, 'equipment_documents'));
  for (const d of rowsOf(candidate, 'equipment_documents')) {
    if (prevDocs.has(d.id)) continue;
    if (d.mime_type && !/^(image\/|application\/pdf)/.test(String(d.mime_type))) errors.push({ code: 'DOC_TYPE', table: 'equipment_documents', id: d.id });
    if (d.data_url && String(d.data_url).length > 7_000_000) errors.push({ code: 'DOC_SIZE', table: 'equipment_documents', id: d.id });
  }

  /* ---------- operational status transitions: Safety Hold, maintenance, failed inspection, TUV ---------- */
  const prevEq = byId(rowsOf(prev, 'equipment'));
  const settings = resolveSettings((candidate.tables.system_settings ?? []) as Db['system_settings']);
  const views = new Map(buildViews(toDb(candidate), settings, now).map((v) => [v.e.id, v]));
  const approvals = rowsOf(candidate, 'pending_approvals') as unknown as PendingApproval[];
  for (const e of rowsOf(candidate, 'equipment') as unknown as Equipment[]) {
    const old = prevEq.get(e.id) as unknown as Equipment | undefined;
    const to = e.operational_status;
    if (old && old.operational_status === to) continue;
    if (!old && !OPERABLE.includes(to)) continue;
    if (old && !capOf('update_status') && actor.role !== 'driver' && !capOf('approve')) {
      errors.push({ code: 'STATUS_ROLE', table: 'equipment', id: e.id, np: e.np_number });
      continue;
    }
    if (!OPERABLE.includes(to)) continue;
    const v = views.get(e.id);
    if (!v) continue;
    const g = evaluateTransition(v, to, actor.role);
    if (!g.allowed) {
      errors.push({ code: g.reasons.includes('SAFETY_HOLD') ? 'SAFETY_HOLD' : `BLOCKED_${g.reasons[0] ?? 'UNKNOWN'}`, table: 'equipment', id: e.id, np: e.np_number });
      continue;
    }
    if (g.reasons.length) {
      // a documented review by an authorised role, recorded with this change
      const at = Date.parse(String(e.operational_status_at ?? nowIso));
      const ok = approvals.some((a) => {
        if (a.equipment_id !== e.id) return false;
        if (!((a.type === 'ready_override' && a.status === 'approved') || (a.type === 'status_change' && a.status === 'completed'))) return false;
        const p = (a.payload ?? {}) as Record<string, unknown>;
        if ((p.to as string | undefined) && p.to !== to) return false;
        const decided = Date.parse(String(a.decided_at ?? ''));
        return (
          !!String(a.decision_note ?? '').trim() &&
          !!String(p.evidence ?? '').trim() &&
          String(a.decided_by ?? '').toLowerCase() === actor.email &&
          OVERRIDE_ROLES.includes(actor.role) &&
          actor.role !== 'driver' &&
          Number.isFinite(decided) &&
          Math.abs(decided - (Number.isFinite(at) ? at : now.getTime())) <= OVERRIDE_WINDOW_MS
        );
      });
      if (!ok) errors.push({ code: g.requiresApproval ? 'APPROVAL_REQUIRED' : 'REVIEW_RECORD_REQUIRED', table: 'equipment', id: e.id, np: e.np_number });
    }
  }

  return errors.length ? { ok: false, errors, dropped } : { ok: true, errors, value: candidate, dropped };
}

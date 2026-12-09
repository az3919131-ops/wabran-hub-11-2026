import type {
  Db,
  Driver,
  Equipment,
  EquipmentLocation,
  EquipmentType,
  MaintenanceRecord,
  OperationalStatus,
  Project,
  Role,
  SafetyIssue,
  Site,
  Ymd,
} from '../data/types';
import { ageHours, diffDays, isSameRiyadhDay, todayInRiyadh } from './dates';
import type { FleetSettings } from './settings';
import { buildTuvInfo, type TuvInfo } from './tuv';

/* ------------------------------------------------------------------ readiness engine */

export type FlagCode =
  | 'SAFETY_HOLD'
  | 'TUV_EXPIRED'
  | 'TUV_NO_RECORD'
  | 'UNDER_MAINTENANCE'
  | 'MAINTENANCE_OVERDUE'
  | 'INSPECTION_VERIFICATION_REQUIRED'
  | 'INSPECTION_OVERDUE'
  | 'INSPECTION_FAILED'
  | 'CERTIFICATE_NOT_ATTACHED'
  | 'STATUS_NOT_OPERABLE'
  | 'STATUS_UNKNOWN';

export interface ReadinessFlag {
  code: FlagCode;
  severity: 'block' | 'warn' | 'info';
}

export interface Readiness {
  level: 'blocked' | 'attention' | 'clear';
  flags: ReadinessFlag[];
  /** The equipment may be treated as ready for work: operational status says so AND nothing blocks it. */
  readyForWork: boolean;
}

export interface ReadinessInput {
  status: OperationalStatus;
  tuv: TuvInfo;
  openSafety: SafetyIssue[];
  maintenance: MaintenanceView;
  inspection: InspectionView;
}

/**
 * Company-policy rules. A valid-looking TUV date is never sufficient on its own:
 * safety holds, maintenance, failed inspections and unverified data all take part in the decision.
 */
export function evaluateReadiness(i: ReadinessInput): Readiness {
  const flags: ReadinessFlag[] = [];
  const add = (code: FlagCode, severity: ReadinessFlag['severity']) => flags.push({ code, severity });

  if (i.openSafety.some((s) => s.severity === 'critical')) add('SAFETY_HOLD', 'block');
  if (i.tuv.status === 'expired') add('TUV_EXPIRED', 'block');
  else if (i.tuv.status === 'no_record') add('TUV_NO_RECORD', 'block');
  if (i.status === 'under_maintenance' || i.maintenance.status === 'in_progress') add('UNDER_MAINTENANCE', 'block');
  if (i.maintenance.status === 'overdue') add('MAINTENANCE_OVERDUE', 'warn');
  if (i.inspection.status === 'failed') add('INSPECTION_FAILED', 'block');
  else if (i.inspection.status === 'overdue') add('INSPECTION_OVERDUE', 'warn');
  if (i.tuv.status !== 'no_record' && i.tuv.status !== 'expired' && i.tuv.needsVerification) add('INSPECTION_VERIFICATION_REQUIRED', 'warn');
  if (i.tuv.status !== 'no_record' && !i.tuv.hasAttachment) add('CERTIFICATE_NOT_ATTACHED', 'info');
  if (['out_of_service', 'unavailable', 'awaiting_tuv', 'awaiting_documents', 'under_inspection'].includes(i.status)) add('STATUS_NOT_OPERABLE', 'warn');
  if (i.status === 'unknown') add('STATUS_UNKNOWN', 'info');

  const level = flags.some((f) => f.severity === 'block') ? 'blocked' : flags.some((f) => f.severity === 'warn') ? 'attention' : 'clear';
  const readyForWork = level !== 'blocked' && (i.status === 'available' || i.status === 'standby');
  return { level, flags, readyForWork };
}

/* ------------------------------------------------------------------ status transitions */

export interface TransitionResult {
  allowed: boolean;
  /** Needs an authorised approver before it takes effect (never decided by the driver alone). */
  requiresApproval: boolean;
  reasons: FlagCode[];
}

const OPERABLE: OperationalStatus[] = ['available', 'working', 'standby'];
export const OVERRIDE_ROLES: Role[] = ['admin', 'logistics_manager', 'fleet_supervisor'];

/**
 * Guard for moving equipment into an operable state.
 *  - open critical safety issue → hard stop for everybody (must be closed first);
 *  - active maintenance / failed inspection → hard stop;
 *  - expired or missing TUV → only through an approval by an authorised role (policy review);
 *  - drivers can never self-approve a sensitive change.
 */
export function evaluateTransition(view: Pick<EquipmentView, 'readiness' | 'tuv' | 'openSafety'>, to: OperationalStatus, role: Role): TransitionResult {
  if (!OPERABLE.includes(to)) return { allowed: true, requiresApproval: false, reasons: [] };
  const codes = view.readiness.flags.filter((f) => f.severity === 'block').map((f) => f.code);
  const hard = codes.filter((c) => c === 'SAFETY_HOLD' || c === 'UNDER_MAINTENANCE' || c === 'INSPECTION_FAILED');
  if (hard.length) return { allowed: false, requiresApproval: false, reasons: hard };
  const soft = codes.filter((c) => c === 'TUV_EXPIRED' || c === 'TUV_NO_RECORD');
  if (soft.length) {
    return { allowed: true, requiresApproval: !OVERRIDE_ROLES.includes(role) || role === 'driver', reasons: soft };
  }
  if (role === 'driver' && view.tuv.needsVerification && to !== 'working' && to !== 'standby') {
    // a driver may report "working"/"standby" but may not declare equipment "available" with unverified data
    return { allowed: true, requiresApproval: true, reasons: ['INSPECTION_VERIFICATION_REQUIRED'] };
  }
  return { allowed: true, requiresApproval: false, reasons: [] };
}

/* ------------------------------------------------------------------ derived views */

export interface MaintenanceView {
  status: 'overdue' | 'in_progress' | 'due_soon' | 'ok' | 'unknown';
  last: Ymd | null;
  next: Ymd | null;
  open: MaintenanceRecord[];
}
export interface InspectionView {
  status: 'overdue' | 'due_soon' | 'failed' | 'ok' | 'no_data';
  last: Ymd | null;
  next: Ymd | null;
}
export interface LocationView {
  loc: EquipmentLocation | null;
  freshness: 'recent' | 'stale' | 'unknown';
  ageHours: number | null;
}

export interface EquipmentView {
  e: Equipment;
  type: EquipmentType | null;
  project: Project | null;
  site: Site | null;
  driver: Driver | null;
  operator: Driver | null;
  tuv: TuvInfo;
  location: LocationView;
  maintenance: MaintenanceView;
  inspection: InspectionView;
  openSafety: SafetyIssue[];
  readiness: Readiness;
  updatedToday: boolean;
  needsInspection: boolean;
  urgent: boolean;
  /** Mutually exclusive availability bucket used by the dashboard. */
  availability: 'working' | 'ready' | 'blocked' | 'maintenance' | 'inspection' | 'out_of_service' | 'unknown';
}

export function buildMaintenanceView(records: MaintenanceRecord[], settings: FleetSettings, today: Ymd): MaintenanceView {
  if (records.length === 0) return { status: 'unknown', last: null, next: null, open: [] };
  const open = records.filter((r) => r.status !== 'completed' && r.status !== 'cancelled');
  const completed = records.filter((r) => r.status === 'completed' && r.last_date).map((r) => r.last_date!).sort();
  const lastAny = [...records.map((r) => r.last_date).filter(Boolean) as string[]].sort().pop() ?? null;
  const nexts = open.map((r) => r.next_date).filter(Boolean).sort() as string[];
  const next = nexts[0] ?? null;
  let status: MaintenanceView['status'] = 'ok';
  if (open.some((r) => r.status === 'in_progress')) status = 'in_progress';
  else if (open.some((r) => r.status === 'overdue') || (next !== null && next < today)) status = 'overdue';
  else if (next !== null && diffDays(today, next) <= settings.due_soon_days) status = 'due_soon';
  return { status, last: completed.pop() ?? lastAny, next, open };
}

export function buildInspectionView(
  inspections: Array<{ kind: string; inspection_date: Ymd; next_due_date?: Ymd | null; result: string }>,
  settings: FleetSettings,
  today: Ymd,
): InspectionView {
  const periodic = inspections.filter((i) => i.kind === 'periodic' || i.kind === 'safety').sort((a, b) => a.inspection_date.localeCompare(b.inspection_date));
  if (periodic.length === 0) return { status: 'no_data', last: null, next: null };
  const latest = periodic[periodic.length - 1];
  const next = latest.next_due_date ?? null;
  let status: InspectionView['status'] = 'ok';
  if (latest.result === 'fail') status = 'failed';
  else if (next && next < today) status = 'overdue';
  else if (next && diffDays(today, next) <= settings.due_soon_days) status = 'due_soon';
  return { status, last: latest.inspection_date, next };
}

export function latestLocation(locs: EquipmentLocation[]): EquipmentLocation | null {
  let best: EquipmentLocation | null = null;
  for (const l of locs) if (!best || l.reported_at > best.reported_at) best = l;
  return best;
}

export function locationFreshness(loc: EquipmentLocation | null, settings: FleetSettings, now: Date): LocationView {
  if (!loc) return { loc: null, freshness: 'unknown', ageHours: null };
  const h = ageHours(loc.reported_at, now);
  return { loc, freshness: h !== null && h <= settings.location_recent_hours ? 'recent' : 'stale', ageHours: h };
}

function groupBy<T>(arr: T[], key: (t: T) => string | null | undefined): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of arr) {
    const k = key(x);
    if (!k) continue;
    const l = m.get(k);
    if (l) l.push(x);
    else m.set(k, [x]);
  }
  return m;
}

export function buildViews(db: Db, settings: FleetSettings, now: Date = new Date()): EquipmentView[] {
  const today = todayInRiyadh(now);
  const certs = groupBy(db.tuv_certificates, (c) => c.equipment_id);
  const docs = groupBy(db.equipment_documents.filter((d) => d.doc_type === 'tuv_certificate' && !d.archived), (d) => d.equipment_id);
  const maint = groupBy(db.maintenance_records, (m) => m.equipment_id);
  const insp = groupBy(db.inspections, (i) => i.equipment_id);
  const safety = groupBy(db.safety_issues.filter((s) => s.status === 'open'), (s) => s.equipment_id);
  const locs = groupBy(db.equipment_locations, (l) => l.equipment_id);
  const daily = groupBy(db.daily_equipment_status.filter((d) => d.status_date === today), (d) => d.equipment_id);
  const types = new Map(db.equipment_types.map((t) => [t.id, t]));
  const projects = new Map(db.projects.map((p) => [p.id, p]));
  const sites = new Map(db.sites.map((s) => [s.id, s]));
  const drivers = new Map(db.drivers.map((d) => [d.id, d]));
  const operators = new Map(db.operators.map((d) => [d.id, d]));

  return db.equipment
    .filter((e) => e.active !== false)
    .map((e) => {
      const hasDoc = (docs.get(e.id)?.length ?? 0) > 0;
      const tuv = buildTuvInfo(certs.get(e.id) ?? [], settings, today, hasDoc || !!certs.get(e.id)?.some((c) => c.document_id));
      const maintenance = buildMaintenanceView(maint.get(e.id) ?? [], settings, today);
      const inspection = buildInspectionView(insp.get(e.id) ?? [], settings, today);
      const openSafety = safety.get(e.id) ?? [];
      const readiness = evaluateReadiness({ status: e.operational_status, tuv, openSafety, maintenance, inspection });
      const location = locationFreshness(latestLocation(locs.get(e.id) ?? []), settings, now);
      const updatedToday = (daily.get(e.id)?.length ?? 0) > 0 || isSameRiyadhDay(e.last_activity_at, now);
      const needsInspection =
        ['overdue', 'due_soon', 'failed'].includes(inspection.status) ||
        tuv.status === 'expired' ||
        tuv.status === 'no_record' ||
        (tuv.days !== null && tuv.days <= 30) ||
        e.operational_status === 'under_inspection' ||
        e.operational_status === 'awaiting_tuv';
      const urgent =
        readiness.level === 'blocked' ||
        tuv.band === 'red' ||
        tuv.band === 'darkred' ||
        maintenance.status === 'overdue' ||
        openSafety.length > 0;
      let availability: EquipmentView['availability'];
      if (e.operational_status === 'under_maintenance' || maintenance.status === 'in_progress') availability = 'maintenance';
      else if (e.operational_status === 'under_inspection' || e.operational_status === 'awaiting_tuv') availability = 'inspection';
      else if (e.operational_status === 'out_of_service' || e.operational_status === 'unavailable') availability = 'out_of_service';
      else if (e.operational_status === 'unknown') availability = 'unknown';
      else if (readiness.level === 'blocked') availability = 'blocked';
      else if (e.operational_status === 'working') availability = 'working';
      else availability = readiness.readyForWork ? 'ready' : 'blocked';
      return {
        e,
        type: e.equipment_type_id ? (types.get(e.equipment_type_id) ?? null) : null,
        project: e.project_id ? (projects.get(e.project_id) ?? null) : null,
        site: e.site_id ? (sites.get(e.site_id) ?? null) : null,
        driver: e.assigned_driver_id ? (drivers.get(e.assigned_driver_id) ?? null) : null,
        operator: e.assigned_operator_id ? (operators.get(e.assigned_operator_id) ?? null) : null,
        tuv,
        location,
        maintenance,
        inspection,
        openSafety,
        readiness,
        updatedToday,
        needsInspection,
        urgent,
        availability,
      };
    });
}

/* ------------------------------------------------------------------ KPIs */

export interface FleetKpis {
  total: number;
  ready: number;
  working: number;
  stopped: number;
  maintenance: number;
  inspection: number;
  tuvValid: number;
  tuvExpired: number;
  exp30: number;
  exp60: number;
  exp90: number;
  noRecord: number;
  notVerified: number;
  recentLocation: number;
  staleLocation: number;
  unknownLocation: number;
  urgent: number;
  notUpdatedToday: number;
}

export function computeKpis(views: EquipmentView[]): FleetKpis {
  const c = (f: (v: EquipmentView) => boolean) => views.filter(f).length;
  return {
    total: views.length,
    ready: c((v) => v.availability === 'ready'),
    working: c((v) => v.availability === 'working'),
    stopped: c((v) => v.availability === 'out_of_service' || v.availability === 'blocked'),
    maintenance: c((v) => v.availability === 'maintenance'),
    inspection: c((v) => v.availability === 'inspection'),
    tuvValid: c((v) => v.tuv.days !== null && v.tuv.days >= 0),
    tuvExpired: c((v) => v.tuv.status === 'expired'),
    exp30: c((v) => v.tuv.days !== null && v.tuv.days >= 0 && v.tuv.days <= 30),
    exp60: c((v) => v.tuv.days !== null && v.tuv.days >= 0 && v.tuv.days <= 60),
    exp90: c((v) => v.tuv.days !== null && v.tuv.days >= 0 && v.tuv.days <= 90),
    noRecord: c((v) => v.tuv.status === 'no_record'),
    notVerified: c((v) => v.tuv.days !== null && v.tuv.verification !== 'verified_by_reviewer'),
    recentLocation: c((v) => v.location.freshness === 'recent'),
    staleLocation: c((v) => v.location.freshness === 'stale'),
    unknownLocation: c((v) => v.location.freshness === 'unknown'),
    urgent: c((v) => v.urgent),
    notUpdatedToday: c((v) => !v.updatedToday),
  };
}

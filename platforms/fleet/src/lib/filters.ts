import type { LocationSource, OperationalStatus, Ymd } from '../data/types';
import type { EquipmentView } from './readiness';

export type TuvFilter = 'valid' | 'on_track' | 'expired' | 'exp30' | 'exp60' | 'exp90' | 'expiring_soon' | 'no_record' | 'verification_required' | 'verification_failed';
export type Fresh = 'recent' | 'stale' | 'unknown';

export interface FleetFilter {
  q: string;
  np: string;
  plate: string;
  types: string[];
  manufacturers: string[];
  models: string[];
  projects: string[];
  sites: string[];
  drivers: string[]; // driver ids ('none' = unassigned)
  tuv: TuvFilter[];
  op: OperationalStatus[];
  availability: EquipmentView['availability'][];
  maintenance: EquipmentView['maintenance']['status'][];
  inspection: EquipmentView['inspection']['status'][];
  freshness: Fresh[];
  locationSources: LocationSource[];
  expiryFrom: Ymd | '';
  expiryTo: Ymd | '';
  lastUpdateFrom: Ymd | '';
  lastUpdateTo: Ymd | '';
  notUpdatedToday: boolean;
  needsInspection: boolean;
  urgent: boolean;
}

export const EMPTY_FILTER: FleetFilter = {
  q: '',
  np: '',
  plate: '',
  types: [],
  manufacturers: [],
  models: [],
  projects: [],
  sites: [],
  drivers: [],
  tuv: [],
  op: [],
  availability: [],
  maintenance: [],
  inspection: [],
  freshness: [],
  locationSources: [],
  expiryFrom: '',
  expiryTo: '',
  lastUpdateFrom: '',
  lastUpdateTo: '',
  notUpdatedToday: false,
  needsInspection: false,
  urgent: false,
};

export function activeFilterCount(f: FleetFilter): number {
  let n = 0;
  for (const [k, v] of Object.entries(f)) {
    const d = (EMPTY_FILTER as unknown as Record<string, unknown>)[k];
    if (Array.isArray(v)) n += v.length ? 1 : 0;
    else if (v !== d && v !== '' && v !== false) n += 1;
  }
  return n;
}

const has = <T,>(arr: T[], v: T | null | undefined) => arr.length === 0 || (v !== null && v !== undefined && arr.includes(v));

function matchesTuv(v: EquipmentView, c: TuvFilter): boolean {
  const d = v.tuv.days;
  switch (c) {
    case 'valid':
      return d !== null && d >= 0;
    case 'on_track':
      return v.tuv.status === 'valid';
    case 'expired':
      return v.tuv.status === 'expired';
    case 'exp30':
      return d !== null && d >= 0 && d <= 30;
    case 'exp60':
      return d !== null && d >= 0 && d <= 60;
    case 'exp90':
      return d !== null && d >= 0 && d <= 90;
    case 'expiring_soon':
      return v.tuv.status === 'expiring_soon';
    case 'no_record':
      return v.tuv.status === 'no_record';
    case 'verification_required':
      return v.tuv.needsVerification && v.tuv.verification !== 'verification_failed';
    case 'verification_failed':
      return v.tuv.verification === 'verification_failed';
  }
}

/** Single place where every page filters equipment — so charts, KPIs and tables always agree (cross-filtering). */
export function applyFilter(views: EquipmentView[], f: FleetFilter): EquipmentView[] {
  const q = f.q.trim().toLowerCase();
  const np = f.np.trim().toLowerCase();
  const plate = f.plate.trim().toLowerCase();
  return views.filter((v) => {
    const e = v.e;
    if (q) {
      const hay = [e.np_number, e.description, e.equipment_type, e.manufacturer, e.model, e.plate_number, e.serial_number, v.driver?.full_name, v.project?.name, v.site?.name].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (np && !e.np_number.toLowerCase().includes(np)) return false;
    if (plate && !(e.plate_number ?? '').toLowerCase().includes(plate)) return false;
    if (!has(f.types, e.equipment_type)) return false;
    if (!has(f.manufacturers, e.manufacturer ?? '—')) return false;
    if (!has(f.models, e.model ?? '—')) return false;
    if (!has(f.projects, e.project_id ?? 'none')) return false;
    if (!has(f.sites, e.site_id ?? 'none')) return false;
    if (!has(f.drivers, e.assigned_driver_id ?? 'none')) return false;
    if (f.tuv.length && !f.tuv.some((c) => matchesTuv(v, c))) return false;
    if (!has(f.op, e.operational_status)) return false;
    if (!has(f.availability, v.availability)) return false;
    if (!has(f.maintenance, v.maintenance.status)) return false;
    if (!has(f.inspection, v.inspection.status)) return false;
    if (!has(f.freshness, v.location.freshness)) return false;
    if (f.locationSources.length && !(v.location.loc && f.locationSources.includes(v.location.loc.source))) return false;
    if (f.expiryFrom && !(v.tuv.expiry && v.tuv.expiry >= f.expiryFrom)) return false;
    if (f.expiryTo && !(v.tuv.expiry && v.tuv.expiry <= f.expiryTo)) return false;
    const lastUpd = (e.last_activity_at ?? '').slice(0, 10);
    if (f.lastUpdateFrom && !(lastUpd && lastUpd >= f.lastUpdateFrom)) return false;
    if (f.lastUpdateTo && !(lastUpd && lastUpd <= f.lastUpdateTo)) return false;
    if (f.notUpdatedToday && v.updatedToday) return false;
    if (f.needsInspection && !v.needsInspection) return false;
    if (f.urgent && !v.urgent) return false;
    return true;
  });
}

export function distinct(views: EquipmentView[], pick: (v: EquipmentView) => string | null | undefined): string[] {
  return [...new Set(views.map(pick).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));
}

import type { EquipmentAssignment, Ymd } from '../data/types';

const OPEN_END = '9999-12-31';

export interface AssignmentConflict {
  kind: 'equipment' | 'driver';
  other: EquipmentAssignment;
}

const live = (a: EquipmentAssignment) => a.status === 'planned' || a.status === 'active';

export function overlaps(aStart: Ymd, aEnd: Ymd | null | undefined, bStart: Ymd, bEnd: Ymd | null | undefined): boolean {
  return aStart <= (bEnd ?? OPEN_END) && bStart <= (aEnd ?? OPEN_END);
}

/**
 * Same equipment on two overlapping assignments → conflict (kind: equipment).
 * Same driver on two overlapping assignments of different equipment → conflict (kind: driver).
 */
export function findConflicts(all: EquipmentAssignment[], candidate: Pick<EquipmentAssignment, 'id' | 'equipment_id' | 'driver_id' | 'operator_id' | 'start_date' | 'end_date' | 'status'>): AssignmentConflict[] {
  if (!live(candidate as EquipmentAssignment)) return [];
  const out: AssignmentConflict[] = [];
  for (const o of all) {
    if (o.id === candidate.id || !live(o)) continue;
    if (!overlaps(candidate.start_date, candidate.end_date, o.start_date, o.end_date)) continue;
    if (o.equipment_id === candidate.equipment_id) out.push({ kind: 'equipment', other: o });
    else if ((candidate.driver_id && o.driver_id === candidate.driver_id) || (candidate.operator_id && o.operator_id === candidate.operator_id)) out.push({ kind: 'driver', other: o });
  }
  return out;
}

export function allConflicts(all: EquipmentAssignment[]): Array<{ a: EquipmentAssignment; b: EquipmentAssignment; kind: 'equipment' | 'driver' }> {
  const out: Array<{ a: EquipmentAssignment; b: EquipmentAssignment; kind: 'equipment' | 'driver' }> = [];
  const l = all.filter(live);
  for (let i = 0; i < l.length; i++) {
    for (let j = i + 1; j < l.length; j++) {
      const a = l[i];
      const b = l[j];
      if (!overlaps(a.start_date, a.end_date, b.start_date, b.end_date)) continue;
      if (a.equipment_id === b.equipment_id) out.push({ a, b, kind: 'equipment' });
      else if ((a.driver_id && a.driver_id === b.driver_id) || (a.operator_id && a.operator_id === b.operator_id)) out.push({ a, b, kind: 'driver' });
    }
  }
  return out;
}

export function activeAssignment(all: EquipmentAssignment[], equipmentId: string, today: Ymd): EquipmentAssignment | null {
  return all.find((a) => a.equipment_id === equipmentId && live(a) && a.start_date <= today && today <= (a.end_date ?? OPEN_END)) ?? null;
}

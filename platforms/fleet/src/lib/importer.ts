import type {
  DailyEquipmentStatus,
  Db,
  Equipment,
  EquipmentType,
  MaintenanceRecord,
  OperationalStatus,
  PendingApproval,
  TableName,
  TuvCertificate,
} from '../data/types';
import { OPERATIONAL_STATUSES } from '../data/types';
import { TYPE_NAME_AR, normalizeNp, parseDescription, typeCode } from './equipmentText';
import { uid } from './id';
import { isValidYmd, toYmd } from './dates';
import { parseExpiryText } from './tuv';
import type { Cell, SheetData } from './xlsxIO';

export type ImportMode = 'snapshot' | 'add_new' | 'update_existing' | 'inspections' | 'maintenance' | 'daily_status';
export const IMPORT_MODES: ImportMode[] = ['snapshot', 'add_new', 'update_existing', 'inspections', 'maintenance', 'daily_status'];

export interface FieldDef {
  key: string;
  label: string;
  required?: boolean;
  synonyms: string[];
}

const NP: FieldDef = { key: 'np_number', label: 'NP#', required: true, synonyms: ['np#', 'np', 'np no', 'np number', 'np.', 'رقم np', 'equipment id', 'equipment no', 'رقم المعدة', 'رقم'] };
const EQUIP_FIELDS: FieldDef[] = [
  { key: 'sl_number', label: 'SL#', synonyms: ['sl#', 'sl', 'sl no', 'م', 'serial no', 'sr', 'sr#'] },
  { key: 'description', label: 'Description', synonyms: ['description', 'desc', 'equipment', 'equipment description', 'الوصف', 'المعدة', 'وصف المعدة'] },
  { key: 'equipment_type', label: 'Equipment Type', synonyms: ['type', 'equipment type', 'نوع المعدة', 'النوع'] },
  { key: 'manufacturer', label: 'Manufacturer', synonyms: ['manufacturer', 'make', 'brand', 'الشركة المصنعة', 'الماركة'] },
  { key: 'model', label: 'Model', synonyms: ['model', 'الموديل'] },
  { key: 'plate_number', label: 'Plate Number', synonyms: ['plate', 'plate number', 'plate no', 'رقم اللوحة', 'اللوحة'] },
  { key: 'serial_number', label: 'Serial Number', synonyms: ['serial', 'serial number', 'الرقم التسلسلي'] },
  { key: 'chassis_number', label: 'Chassis Number', synonyms: ['chassis', 'chassis number', 'رقم الشاسيه', 'الشاسيه'] },
  { key: 'asset_number', label: 'Asset Number', synonyms: ['asset', 'asset number', 'asset no', 'رقم الأصل'] },
  { key: 'department', label: 'Department', synonyms: ['department', 'dept', 'الإدارة'] },
  { key: 'contractor', label: 'Contractor', synonyms: ['contractor', 'المقاول'] },
];
const EXPIRY: FieldDef = { key: 'expiry_text', label: 'Date of Expiration', required: true, synonyms: ['date of expiration', 'expiry', 'expiry date', 'expiration', 'valid till', 'valid until', 'تاريخ الانتهاء', 'تاريخ انتهاء الشهادة', 'date of expiry'] };

export const MODE_FIELDS: Record<ImportMode, FieldDef[]> = {
  snapshot: [NP, EQUIP_FIELDS[0], EQUIP_FIELDS[1], EXPIRY, { key: 'certificate_number', label: 'Certificate No.', synonyms: ['certificate', 'certificate no', 'certificate number', 'cert no', 'رقم الشهادة'] }, { key: 'inspection_date', label: 'Inspection Date', synonyms: ['inspection date', 'date of inspection', 'تاريخ الفحص'] }],
  add_new: [NP, ...EQUIP_FIELDS],
  update_existing: [NP, ...EQUIP_FIELDS],
  inspections: [
    NP,
    EXPIRY,
    { key: 'certificate_number', label: 'Certificate No.', synonyms: ['certificate', 'certificate no', 'certificate number', 'cert no', 'رقم الشهادة'] },
    { key: 'inspection_date', label: 'Inspection Date', synonyms: ['inspection date', 'date of inspection', 'تاريخ الفحص'] },
    { key: 'agency', label: 'Inspection Agency', synonyms: ['agency', 'inspection agency', 'inspection company', 'جهة الفحص'] },
    { key: 'result', label: 'Result', synonyms: ['result', 'inspection result', 'النتيجة'] },
    { key: 'next_inspection_date', label: 'Next Inspection', synonyms: ['next inspection', 'next inspection date', 'الفحص القادم'] },
  ],
  maintenance: [
    NP,
    { key: 'maintenance_type', label: 'Maintenance Type', synonyms: ['type', 'maintenance type', 'نوع الصيانة'] },
    { key: 'status', label: 'Status', synonyms: ['status', 'الحالة'] },
    { key: 'last_date', label: 'Last Maintenance', synonyms: ['last maintenance', 'last maintenance date', 'last date', 'آخر صيانة'] },
    { key: 'next_date', label: 'Next Maintenance', synonyms: ['next maintenance', 'next maintenance date', 'next date', 'الصيانة القادمة'] },
    { key: 'odometer', label: 'Odometer', synonyms: ['odometer', 'km', 'عداد'] },
    { key: 'engine_hours', label: 'Engine Hours', synonyms: ['engine hours', 'hours', 'ساعات التشغيل'] },
    { key: 'notes', label: 'Notes', synonyms: ['notes', 'remarks', 'ملاحظات'] },
  ],
  daily_status: [
    NP,
    { key: 'status_date', label: 'Date', required: true, synonyms: ['date', 'status date', 'التاريخ'] },
    { key: 'current_status', label: 'Current Status', required: true, synonyms: ['status', 'current status', 'الحالة', 'الموقف'] },
    { key: 'working_hours', label: 'Working Hours', synonyms: ['working hours', 'work hours', 'ساعات العمل'] },
    { key: 'engine_hours', label: 'Engine Hours', synonyms: ['engine hours', 'ساعات المحرك'] },
    { key: 'location_text', label: 'Location', synonyms: ['location', 'site', 'الموقع'] },
    { key: 'stop_reason', label: 'Stop Reason', synonyms: ['reason', 'stop reason', 'سبب التوقف'] },
    { key: 'remarks', label: 'Remarks', synonyms: ['remarks', 'notes', 'ملاحظات'] },
  ],
};

/* ---------------------------------------------------------------- header detection / mapping */

const squash = (v: Cell | string): string =>
  String(v ?? '')
    .toLowerCase()
    .replace(/[\s_]+/g, '');
const norm = squash;

export function detectHeaderRow(grid: Cell[][], mode: ImportMode): number {
  const wanted = MODE_FIELDS[mode].flatMap((f) => f.synonyms.map(squash));
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < Math.min(grid.length, 25); i++) {
    const score = grid[i].filter((c) => c !== null && wanted.includes(norm(c))).length;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  return best;
}

export type Mapping = Record<string, number | null>;

export function autoMap(headers: Cell[], mode: ImportMode): Mapping {
  const map: Mapping = {};
  const used = new Set<number>();
  for (const f of MODE_FIELDS[mode]) {
    let idx: number | null = null;
    for (let i = 0; i < headers.length; i++) {
      if (used.has(i)) continue;
      if (f.synonyms.map(squash).includes(norm(headers[i]))) {
        idx = i;
        break;
      }
    }
    if (idx !== null) used.add(idx);
    map[f.key] = idx;
  }
  return map;
}

/** First non-empty cell above the header (e.g. "TUV AUSTRIA, NAJRAN SCECO. PROJECT"). */
export function detectTitle(grid: Cell[][], headerIdx: number): string | null {
  for (let i = 0; i < headerIdx; i++) {
    const c = grid[i].find((x) => x !== null && String(x).trim() !== '');
    if (c !== undefined && c !== null) return String(c).trim();
  }
  return null;
}

export function detectAgency(title: string | null): string | null {
  if (!title) return null;
  if (/t[uü]v\s*austria/i.test(title)) return 'TÜV AUSTRIA';
  return null;
}

/* ---------------------------------------------------------------- value parsers */

export function parseOperationalStatus(v: unknown): OperationalStatus | null {
  const t = String(v ?? '').toLowerCase().replace(/[\s-]+/g, '_').trim();
  if (!t) return null;
  if ((OPERATIONAL_STATUSES as readonly string[]).includes(t)) return t as OperationalStatus;
  const map: Record<string, OperationalStatus> = {
    running: 'working', active: 'working', in_use: 'working', operating: 'working', تعمل: 'working', يعمل: 'working', 'تعمل_حالياً': 'working', 'تعمل_حاليا': 'working',
    متاحة: 'available', 'متاحة_للعمل': 'available', جاهزة: 'available', ready: 'available',
    متوقفة: 'out_of_service', stopped: 'out_of_service', down: 'out_of_service', breakdown: 'out_of_service', 'خارج_الخدمة': 'out_of_service',
    'تحت_الصيانة': 'under_maintenance', maintenance: 'under_maintenance',
    'في_انتظار_الفحص': 'under_inspection', 'تحت_الفحص': 'under_inspection', inspection: 'under_inspection',
    احتياط: 'standby',
  };
  return map[t] ?? null;
}

export function parseFlexibleDate(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    // Excel serial date
    if (v > 20000 && v < 80000) {
      const ms = Math.round((v - 25569) * 86400 * 1000);
      const d = new Date(ms);
      return toYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    return null;
  }
  const p = parseExpiryText(String(v));
  if (p.date) return p.date;
  const iso = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso && isValidYmd(+iso[1], +iso[2], +iso[3])) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
}

const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const toStr = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};

/* ---------------------------------------------------------------- plan */

export type RowAction = 'add' | 'update' | 'conflict' | 'unchanged' | 'skip' | 'error';
export interface PlanIssue {
  level: 'error' | 'warning' | 'info';
  code: string;
  message: string;
}
export interface FieldChange {
  field: string;
  from: unknown;
  to: unknown;
}
export interface PlanRow {
  rowNo: number;
  np: string;
  label: string;
  action: RowAction;
  issues: PlanIssue[];
  changes: FieldChange[];
}
export interface PlanWrite {
  table: TableName;
  row: Record<string, unknown> & { id: string };
}
export interface ImportPlan {
  mode: ImportMode;
  fileName: string;
  sheetName: string;
  title: string | null;
  rows: PlanRow[];
  writes: PlanWrite[];
  /** writes of rows in conflict with newer in-app changes: applied only when the user confirms them explicitly */
  heldWrites: PlanWrite[];
  counts: { total: number; add: number; update: number; conflict: number; unchanged: number; skip: number; error: number };
  duplicateNps: string[];
  duplicateSl: string[];
}

export interface PlanArgs {
  mode: ImportMode;
  sheet: SheetData;
  headerRowIndex: number;
  mapping: Mapping;
  db: Db;
  fileName: string;
  batchId: string;
  now: Date;
  userLabel?: string;
  defaultProjectId?: string | null;
  /** guard hook so bulk imports cannot bypass safety/TUV status rules */
  evalTransition?: (equipmentId: string, to: OperationalStatus) => { allowed: boolean; requiresApproval: boolean; reasons: string[] };
}

export function buildPlan(a: PlanArgs): ImportPlan {
  const { mode, sheet, mapping, db } = a;
  const nowIso = a.now.toISOString();
  const title = detectTitle(sheet.grid, a.headerRowIndex);
  const agency = detectAgency(title);
  const headers = sheet.grid[a.headerRowIndex] ?? [];
  const body = sheet.grid.slice(a.headerRowIndex + 1);
  const g = (row: Cell[], key: string): Cell => {
    const i = mapping[key];
    return i === null || i === undefined ? null : (row[i] ?? null);
  };

  const rows: PlanRow[] = [];
  const writes: PlanWrite[] = [];
  const push = (table: TableName, row: Record<string, unknown> & { id: string }) => writes.push({ table, row });
  const heldWrites: PlanWrite[] = [];

  const existingByNp = new Map<string, Equipment>();
  for (const e of db.equipment) existingByNp.set(normalizeNp(e.np_number), e);
  const typeByCode = new Map<string, EquipmentType>();
  for (const t of db.equipment_types) typeByCode.set(t.code, t);
  const newTypes = new Map<string, EquipmentType>();
  const seenNp = new Map<string, number>();
  const slRows = new Map<string, number[]>();
  const duplicateNps: string[] = [];

  // pre-scan for SL# duplicates (information only — SL# is never an identifier)
  body.forEach((r, i) => {
    const sl = toStr(g(r, 'sl_number'));
    if (sl) slRows.set(sl, [...(slRows.get(sl) ?? []), sheet.firstRow + a.headerRowIndex + 1 + i]);
  });
  const duplicateSl = [...slRows.entries()].filter(([, v]) => v.length > 1).map(([k]) => k);

  body.forEach((r, i) => {
    const rowNo = sheet.firstRow + a.headerRowIndex + 1 + i;
    if (r.every((c) => c === null || String(c).trim() === '')) return; // skip blank lines silently
    const npRaw = g(r, 'np_number');
    const np = normalizeNp(npRaw);
    const issues: PlanIssue[] = [];
    const plan: PlanRow = { rowNo, np, label: toStr(g(r, 'description')) ?? np, action: 'skip', issues, changes: [] };
    rows.push(plan);
    const writeStart = writes.length;
    /** a newer change made in the app (or a reviewer decision) would be overwritten by the file → hold the row */
    const hold = (msg: string) => {
      plan.action = 'conflict';
      issues.push({ level: 'warning', code: 'conflict', message: msg });
      heldWrites.push(...writes.splice(writeStart));
    };

    if (!np) {
      plan.action = 'error';
      issues.push({ level: 'error', code: 'missing_np', message: 'NP# is empty' });
      return;
    }
    if (seenNp.has(np)) {
      plan.action = 'skip';
      issues.push({ level: 'error', code: 'duplicate_in_file', message: `NP# ${np} already appears in row ${seenNp.get(np)} of this file` });
      if (!duplicateNps.includes(np)) duplicateNps.push(np);
      return;
    }
    seenNp.set(np, rowNo);

    let existing = existingByNp.get(np);
    if (!existing && typeof npRaw === 'number') {
      // possible loss of leading zeros: 880 in file vs "0880" in register
      const padded = [...existingByNp.keys()].find((k) => /^0+\d+$/.test(k) && k.replace(/^0+/, '') === np);
      if (padded) {
        plan.action = 'skip';
        issues.push({ level: 'error', code: 'np_leading_zero', message: `NP# ${np} is numeric in the file but matches "${padded}" in the register — leading zeros may have been lost. Store the column as text and re-import.` });
        return;
      }
    }

    const sl = toStr(g(r, 'sl_number'));
    if (sl && duplicateSl.includes(sl)) issues.push({ level: 'warning', code: 'sl_duplicate', message: `SL# ${sl} is not unique in the file (rows ${slRows.get(sl)!.join(', ')}) — NP# is used as the identifier` });

    const rawObj: Record<string, unknown> = {};
    headers.forEach((h, ci) => {
      const key = String(h ?? `col${ci + 1}`).trim() || `col${ci + 1}`;
      rawObj[key] = r[ci] ?? null;
    });

    const resolveType = (name: string): EquipmentType => {
      const code = typeCode(name);
      const found = typeByCode.get(code) ?? newTypes.get(code);
      if (found) return found;
      const t: EquipmentType = { id: uid(), code, name_en: name, name_ar: TYPE_NAME_AR[name] ?? name };
      newTypes.set(code, t);
      push('equipment_types', t as unknown as PlanWrite['row']);
      return t;
    };

    /* ---- modes that create/update equipment ---- */
    if (mode === 'snapshot' || mode === 'add_new' || mode === 'update_existing') {
      const description = toStr(g(r, 'description'));
      const explicitType = toStr(g(r, 'equipment_type'));
      const parsed = parseDescription(description);
      const typeName = explicitType ?? parsed.type;
      const manufacturer = toStr(g(r, 'manufacturer')) ?? parsed.manufacturer;
      const fields: Partial<Equipment> = {
        sl_number: sl,
        description: description ?? undefined,
        equipment_type: description || explicitType ? typeName : undefined,
        manufacturer,
        model: toStr(g(r, 'model')),
        plate_number: toStr(g(r, 'plate_number')),
        serial_number: toStr(g(r, 'serial_number')),
        chassis_number: toStr(g(r, 'chassis_number')),
        asset_number: toStr(g(r, 'asset_number')),
        department: toStr(g(r, 'department')),
        contractor: toStr(g(r, 'contractor')),
      };
      const qn: string[] = [...parsed.notes];
      if (sl && duplicateSl.includes(sl)) qn.push(`SL# ${sl} duplicated in source file`);

      if (!description && !explicitType && mode !== 'update_existing' && !existing) {
        issues.push({ level: 'warning', code: 'missing_description', message: 'No description — equipment type will be "Unclassified"' });
      }
      parsed.notes.forEach((n) => issues.push({ level: 'info', code: 'interpretation', message: n }));

      let equipmentId: string;
      if (!existing) {
        if (mode === 'update_existing') {
          plan.action = 'skip';
          issues.push({ level: 'error', code: 'not_found', message: `NP# ${np} not in register — use "Add new equipment"` });
          return;
        }
        const t = resolveType(typeName);
        const eq: Equipment = {
          id: uid(),
          np_number: np,
          sl_number: sl,
          description: description ?? np,
          equipment_type_id: t.id,
          equipment_type: typeName,
          manufacturer,
          model: fields.model ?? null,
          plate_number: fields.plate_number ?? null,
          serial_number: fields.serial_number ?? null,
          chassis_number: fields.chassis_number ?? null,
          asset_number: fields.asset_number ?? null,
          department: fields.department ?? null,
          contractor: fields.contractor ?? null,
          project_id: a.defaultProjectId ?? null,
          operational_status: 'unknown',
          operational_status_at: nowIso,
          source_file: a.fileName,
          source_row: rowNo,
          import_date: nowIso,
          import_batch_id: a.batchId,
          source_raw: rawObj,
          quality_notes: qn.length ? qn : null,
          active: true,
          update_source: 'excel',
        };
        push('equipment', eq as unknown as PlanWrite['row']);
        equipmentId = eq.id;
        plan.action = 'add';
        plan.changes.push({ field: 'equipment', from: null, to: `${np} · ${typeName}` });
        existing = eq;
      } else {
        if (mode === 'add_new') {
          plan.action = 'skip';
          issues.push({ level: 'warning', code: 'already_exists', message: `NP# ${np} already exists — skipped (use "Update existing")` });
          return;
        }
        equipmentId = existing.id;
        const patch: Partial<Equipment> = {};
        const consider = (k: keyof Equipment, v: unknown) => {
          if (v === null || v === undefined || v === '') return;
          if ((existing as unknown as Record<string, unknown>)[k] !== v) {
            plan.changes.push({ field: String(k), from: (existing as unknown as Record<string, unknown>)[k] ?? null, to: v });
            (patch as Record<string, unknown>)[k] = v;
          }
        };
        consider('sl_number', sl);
        consider('description', description);
        if (fields.equipment_type) {
          if (existing.equipment_type !== fields.equipment_type) {
            const t = resolveType(fields.equipment_type);
            patch.equipment_type_id = t.id;
          }
          consider('equipment_type', fields.equipment_type);
        }
        for (const k of ['manufacturer', 'model', 'plate_number', 'serial_number', 'chassis_number', 'asset_number', 'department', 'contractor'] as const) consider(k, fields[k]);
        const editedInApp = existing.update_source && existing.update_source !== 'excel' && existing.updated_at && (!existing.import_date || existing.updated_at > existing.import_date);
        if (Object.keys(patch).length) {
          if (editedInApp) plan.issues.push({ level: 'warning', code: 'conflict_pending', message: `NP# ${np} was edited in the app after the last import (${existing.updated_at}) — the file would overwrite: ${Object.keys(patch).join(', ')}` });
          push('equipment', { ...existing, ...patch, source_file: a.fileName, source_row: rowNo, import_date: nowIso, import_batch_id: a.batchId, source_raw: rawObj, update_source: 'excel' } as unknown as PlanWrite['row']);
          plan.action = 'update';
        } else {
          plan.action = 'unchanged';
        }
      }

      /* snapshot: also the TUV certificate row */
      if (mode === 'snapshot') {
        const expText = toStr(g(r, 'expiry_text'));
        const parsedExp = parseExpiryText(g(r, 'expiry_text'));
        if (parsedExp.quality !== 'valid_date') {
          issues.push({ level: 'warning', code: 'incomplete_certificate', message: `Certificate data incomplete (${parsedExp.quality}): "${expText ?? ''}" — treated as NOT a valid certificate` });
        }
        const certs = db.tuv_certificates.filter((c) => c.equipment_id === equipmentId);
        const current = certs.find((c) => c.is_current);
        const sameAsCurrent = current && (current.original_expiry_text ?? '').trim() === (expText ?? '') && current.parsed_expiry_date === parsedExp.date && current.source_file === a.fileName;
        if (!sameAsCurrent) {
          for (const c of certs.filter((x) => x.is_current)) push('tuv_certificates', { ...c, is_current: false } as unknown as PlanWrite['row']);
          const cert: TuvCertificate = {
            id: uid(),
            equipment_id: equipmentId,
            certificate_number: toStr(g(r, 'certificate_number')),
            inspection_agency: agency,
            inspection_date: parseFlexibleDate(g(r, 'inspection_date')),
            parsed_expiry_date: parsedExp.date,
            original_expiry_text: expText,
            data_quality_status: parsedExp.quality,
            verification_status: 'not_independently_verified',
            source_file: a.fileName,
            source_row: rowNo,
            import_date: nowIso,
            import_batch_id: a.batchId,
            is_current: true,
            update_source: 'excel',
          };
          push('tuv_certificates', cert as unknown as PlanWrite['row']);
          plan.changes.push({ field: 'tuv_certificate', from: current?.original_expiry_text ?? null, to: expText });
          if (plan.action === 'unchanged') plan.action = 'update';
          if (current && current.verification_status === 'verified_by_reviewer' && current.parsed_expiry_date !== parsedExp.date) {
            hold(`The current certificate of NP# ${np} was verified by a reviewer (${current.parsed_expiry_date ?? '—'}); the file says "${expText ?? ''}"`);
            return;
          }
          if (current && current.parsed_expiry_date && parsedExp.date && parsedExp.date < current.parsed_expiry_date && current.source_file !== a.fileName) {
            hold(`The file's expiry ${parsedExp.date} is OLDER than the recorded ${current.parsed_expiry_date} for NP# ${np}`);
            return;
          }
        }
      }
      if (plan.issues.some((x) => x.code === 'conflict_pending')) {
        const m = plan.issues.find((x) => x.code === 'conflict_pending')!;
        plan.issues.splice(plan.issues.indexOf(m), 1);
        hold(m.message);
      }
      return;
    }

    /* ---- modes that need an existing equipment ---- */
    if (!existing) {
      plan.action = 'error';
      issues.push({ level: 'error', code: 'equipment_not_found', message: `NP# ${np} not found in register — import equipment first` });
      return;
    }
    const equipmentId = existing.id;

    if (mode === 'inspections') {
      const expText = toStr(g(r, 'expiry_text'));
      const p = parseExpiryText(g(r, 'expiry_text'));
      const current = db.tuv_certificates.find((c) => c.equipment_id === equipmentId && c.is_current);
      const certNo = toStr(g(r, 'certificate_number'));
      if (p.quality !== 'valid_date') issues.push({ level: 'warning', code: 'incomplete_certificate', message: `Certificate data incomplete (${p.quality}) — not treated as valid` });
      if (current && current.parsed_expiry_date === p.date && (current.certificate_number ?? null) === certNo && (current.original_expiry_text ?? '') === (expText ?? '')) {
        plan.action = 'unchanged';
        return;
      }
      for (const c of db.tuv_certificates.filter((x) => x.equipment_id === equipmentId && x.is_current)) push('tuv_certificates', { ...c, is_current: false } as unknown as PlanWrite['row']);
      const resultRaw = String(g(r, 'result') ?? '').toLowerCase();
      push('tuv_certificates', {
        id: uid(),
        equipment_id: equipmentId,
        certificate_number: certNo,
        inspection_agency: toStr(g(r, 'agency')) ?? agency,
        inspection_date: parseFlexibleDate(g(r, 'inspection_date')),
        parsed_expiry_date: p.date,
        original_expiry_text: expText,
        data_quality_status: p.quality,
        verification_status: 'not_independently_verified',
        inspection_result: /pass|ناجح/.test(resultRaw) ? 'pass' : /fail|راسب/.test(resultRaw) ? 'fail' : /cond|مشروط/.test(resultRaw) ? 'conditional' : null,
        next_inspection_date: parseFlexibleDate(g(r, 'next_inspection_date')),
        source_file: a.fileName,
        source_row: rowNo,
        import_date: nowIso,
        import_batch_id: a.batchId,
        is_current: true,
        update_source: 'excel',
      } as unknown as PlanWrite['row']);
      plan.action = current ? 'update' : 'add';
      plan.changes.push({ field: 'tuv_certificate', from: current?.original_expiry_text ?? null, to: expText });
      return;
    }

    if (mode === 'maintenance') {
      const typeRaw = String(g(r, 'maintenance_type') ?? 'other').toLowerCase();
      const mType: MaintenanceRecord['maintenance_type'] = /prevent|وقائ/.test(typeRaw) ? 'preventive' : /correct|تصحيح/.test(typeRaw) ? 'corrective' : /period|دور/.test(typeRaw) ? 'periodic_service' : /repair|إصلاح/.test(typeRaw) ? 'repair' : 'other';
      const stRaw = String(g(r, 'status') ?? '').toLowerCase();
      const st: MaintenanceRecord['status'] = /complete|done|مكتمل/.test(stRaw) ? 'completed' : /progress|جارية/.test(stRaw) ? 'in_progress' : /overdue|متأخر/.test(stRaw) ? 'overdue' : /cancel|ملغ/.test(stRaw) ? 'cancelled' : 'scheduled';
      const last = parseFlexibleDate(g(r, 'last_date'));
      const next = parseFlexibleDate(g(r, 'next_date'));
      if (!last && !next) {
        plan.action = 'error';
        issues.push({ level: 'error', code: 'missing_dates', message: 'Neither last nor next maintenance date could be read' });
        return;
      }
      const dup = db.maintenance_records.find((m) => m.equipment_id === equipmentId && m.last_date === last && m.next_date === next && m.maintenance_type === mType);
      if (dup) {
        plan.action = 'unchanged';
        return;
      }
      push('maintenance_records', { id: uid(), equipment_id: equipmentId, maintenance_type: mType, status: st, last_date: last, next_date: next, odometer: toNum(g(r, 'odometer')), engine_hours: toNum(g(r, 'engine_hours')), notes: toStr(g(r, 'notes')), update_source: 'excel' } as unknown as PlanWrite['row']);
      plan.action = 'add';
      plan.changes.push({ field: 'maintenance', from: null, to: `${mType} ${last ?? ''} → ${next ?? ''}` });
      return;
    }

    if (mode === 'daily_status') {
      const date = parseFlexibleDate(g(r, 'status_date'));
      const st = parseOperationalStatus(g(r, 'current_status'));
      if (!date) {
        plan.action = 'error';
        issues.push({ level: 'error', code: 'bad_date', message: 'Date could not be read' });
        return;
      }
      if (!st) {
        plan.action = 'error';
        issues.push({ level: 'error', code: 'bad_status', message: `Unrecognised status "${String(g(r, 'current_status') ?? '')}"` });
        return;
      }
      const prev = db.daily_equipment_status.find((d) => d.status_date === date && d.equipment_id === equipmentId);
      const row: DailyEquipmentStatus = {
        ...(prev ?? { id: uid() }),
        status_date: date,
        equipment_id: equipmentId,
        driver_id: existing.assigned_driver_id ?? null,
        project_id: existing.project_id ?? null,
        site_id: existing.site_id ?? null,
        current_status: st,
        working_hours: toNum(g(r, 'working_hours')),
        engine_hours: toNum(g(r, 'engine_hours')),
        location_text: toStr(g(r, 'location_text')),
        stop_reason: toStr(g(r, 'stop_reason')),
        remarks: toStr(g(r, 'remarks')),
        source: 'excel',
        update_source: 'excel',
      };
      if (prev && prev.current_status === st && prev.working_hours === row.working_hours && (prev.remarks ?? null) === row.remarks) {
        plan.action = 'unchanged';
        return;
      }
      push('daily_equipment_status', row as unknown as PlanWrite['row']);
      plan.action = prev ? 'update' : 'add';
      plan.changes.push({ field: 'status', from: prev?.current_status ?? existing.operational_status, to: st });
      // propagate to the equipment only when the safety/TUV guard allows it; otherwise ask for approval
      const latestForEquipment = db.daily_equipment_status.filter((d) => d.equipment_id === equipmentId).map((d) => d.status_date).sort().pop();
      if (!latestForEquipment || date >= latestForEquipment) {
        const guard = a.evalTransition?.(equipmentId, st) ?? { allowed: true, requiresApproval: false, reasons: [] };
        if (existing.operational_status !== st) {
          if (guard.allowed && !guard.requiresApproval && guard.reasons.length === 0) {
            push('equipment', { ...existing, operational_status: st, operational_status_at: nowIso, last_activity_at: nowIso, update_source: 'excel' } as unknown as PlanWrite['row']);
          } else if (guard.allowed) {
            const ap: PendingApproval = { id: uid(), type: 'status_change', equipment_id: equipmentId, payload: { to: st, reasons: guard.reasons, date }, status: 'requires_supervisor_review', source: 'excel', requested_by: a.userLabel ?? null };
            push('pending_approvals', ap as unknown as PlanWrite['row']);
            issues.push({ level: 'warning', code: 'needs_approval', message: `Status "${st}" needs supervisor approval: ${guard.reasons.join('; ')}` });
          } else {
            issues.push({ level: 'warning', code: 'status_blocked', message: `Status "${st}" not applied to the equipment: ${guard.reasons.join('; ')}` });
          }
        }
      }
      return;
    }
  });

  const counts = { total: rows.length, add: 0, update: 0, conflict: 0, unchanged: 0, skip: 0, error: 0 };
  for (const r of rows) counts[r.action]++;
  return { mode, fileName: a.fileName, sheetName: sheet.name, title, rows, writes: dedupeWrites(writes), heldWrites: dedupeWrites(heldWrites), counts, duplicateNps, duplicateSl };
}

/** Later writes to the same row replace earlier ones (e.g. a cert deactivated then re-written). */
function dedupeWrites(ws: PlanWrite[]): PlanWrite[] {
  const m = new Map<string, PlanWrite>();
  for (const w of ws) m.set(`${w.table}:${w.row.id}`, w);
  return [...m.values()];
}

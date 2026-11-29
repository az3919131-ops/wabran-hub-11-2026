/**
 * SharePoint Online synchronisation over Microsoft Graph (client-credentials / Sites.Selected, least privilege).
 * Supabase is the system of record; SharePoint lists are a collaboration surface. The engine below is written against
 * two small interfaces (`SpApi`, `DbApi`) so the conflict logic is unit-tested with fakes. The Graph HTTP binding at the
 * bottom has NOT been exercised against a real tenant — the UI states that until a real sync succeeds.
 *
 * Per-item bookkeeping columns in every list:
 *   AppId       stable UUID of the Supabase row (prevents duplicates; upsert key)
 *   AppVersion  the row version the item was last synchronised from
 *   AppHash     hash of the synced business fields at that moment — a different hash means "edited in SharePoint since"
 *   AppSource   who wrote last: app | sharepoint
 */
import type { TableName } from '../../src/data/types';
import { env } from './env';
import { graphToken } from './mailer';

export interface ListDef {
  list: string;
  table: TableName;
  /** DB column → SharePoint internal field name (business fields only) */
  fields: Record<string, string>;
  /** columns that may be changed from SharePoint (everything else is read-only there) */
  pullable: string[];
  /** natural key used to link items created by hand in SharePoint to existing rows (prevents duplicates) */
  naturalKey?: string;
}

export const LISTS: ListDef[] = [
  { list: 'Equipment Master', table: 'equipment', naturalKey: 'np_number', fields: { np_number: 'NP', sl_number: 'SL', description: 'Description', equipment_type: 'EquipmentType', manufacturer: 'Manufacturer', model: 'Model', plate_number: 'PlateNumber', operational_status: 'OperationalStatus', notes: 'Notes' }, pullable: ['description', 'manufacturer', 'model', 'plate_number', 'notes'] },
  { list: 'Drivers', table: 'drivers', fields: { full_name: 'Title', employee_number: 'EmployeeNumber', mobile_number: 'Mobile', duty_status: 'DutyStatus', license_expiry: 'LicenseExpiry' }, pullable: ['full_name', 'employee_number', 'mobile_number', 'license_expiry'] },
  { list: 'TUV Certificates', table: 'tuv_certificates', fields: { equipment_id: 'EquipmentId', certificate_number: 'CertificateNo', inspection_agency: 'Agency', parsed_expiry_date: 'ExpiryDate', original_expiry_text: 'OriginalText', verification_status: 'VerificationStatus', is_current: 'IsCurrent' }, pullable: [] },
  { list: 'Equipment Inspections', table: 'inspections', fields: { equipment_id: 'EquipmentId', kind: 'Kind', inspection_date: 'InspectionDate', next_due_date: 'NextDue', result: 'Result' }, pullable: [] },
  { list: 'Maintenance Records', table: 'maintenance_records', fields: { equipment_id: 'EquipmentId', maintenance_type: 'MaintenanceType', status: 'Status', last_date: 'LastDate', next_date: 'NextDate', notes: 'Notes' }, pullable: ['notes'] },
  { list: 'Equipment Assignments', table: 'equipment_assignments', fields: { equipment_id: 'EquipmentId', start_date: 'StartDate', end_date: 'EndDate', status: 'Status', supervisor: 'Supervisor', notes: 'Notes' }, pullable: ['notes'] },
  { list: 'Equipment Locations', table: 'equipment_locations', fields: { equipment_id: 'EquipmentId', source: 'Source', reported_at: 'ReportedAt', place_text: 'Place' }, pullable: [] }, // coordinates are NOT exported (privacy)
  { list: 'Daily Equipment Status', table: 'daily_equipment_status', fields: { equipment_id: 'EquipmentId', status_date: 'StatusDate', current_status: 'CurrentStatus', working_hours: 'WorkingHours', remarks: 'Remarks' }, pullable: ['remarks'] },
  { list: 'Pending Approvals', table: 'pending_approvals', fields: { type: 'Type', equipment_id: 'EquipmentId', status: 'Status', decision_note: 'DecisionNote' }, pullable: [] },
  { list: 'Notifications History', table: 'notification_logs', fields: { type: 'Type', recipient: 'Recipient', status: 'Status', sent_at: 'SentAt' }, pullable: [] },
];

export const LIBRARY_BY_DOC_TYPE: Record<string, string> = {
  tuv_certificate: 'TUV Certificates', periodic_inspection: 'Inspection Reports', safety_report: 'Inspection Reports', maintenance_report: 'Maintenance Reports',
  registration: 'Equipment Documents', insurance: 'Equipment Documents', other: 'Equipment Documents', driver_license: 'Driver Documents', operator_license: 'Driver Documents', photo: 'Photos',
};

export interface SpItem {
  id: string;
  etag?: string;
  fields: Record<string, unknown>;
}
export interface SpApi {
  ensureList(def: ListDef): Promise<string>;
  items(listId: string): Promise<SpItem[]>;
  create(listId: string, fields: Record<string, unknown>): Promise<SpItem>;
  update(listId: string, itemId: string, fields: Record<string, unknown>, etag?: string): Promise<void>; // throws on etag mismatch (412)
}
export interface DbRow {
  id: string;
  version?: number;
  sharepoint_item_id?: string | null;
  [k: string]: unknown;
}
export interface DbApi {
  rows(table: TableName): Promise<DbRow[]>;
  /** optimistic update; returns false when the version no longer matches (someone changed the row) */
  updateIfVersion(table: TableName, id: string, version: number, patch: Record<string, unknown>): Promise<{ ok: boolean; version?: number }>;
  setItemId(table: TableName, id: string, itemId: string): Promise<void>;
  insert?(table: TableName, row: Record<string, unknown>): Promise<DbRow>;
  log(l: { list_name: string; direction: 'push' | 'pull'; record_id?: string; status: 'success' | 'failed' | 'conflict' | 'skipped'; error?: string; conflict?: Record<string, unknown>; attempts?: number }): Promise<void>;
}

export function hashFields(o: Record<string, unknown>): string {
  const s = JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k] ?? null]));
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const businessFields = (def: ListDef, row: Record<string, unknown>) => Object.fromEntries(Object.entries(def.fields).map(([col, f]) => [f, row[col] ?? null]));

export interface SyncSummary {
  created: number;
  updated: number;
  pulled: number;
  unchanged: number;
  conflicts: number;
  failed: number;
  linked: number;
}

/** One two-way pass for one list. Never overwrites a newer change silently: both-sides-changed ⇒ conflict, logged, untouched. */
export async function syncList(def: ListDef, sp: SpApi, db: DbApi): Promise<SyncSummary> {
  const sum: SyncSummary = { created: 0, updated: 0, pulled: 0, unchanged: 0, conflicts: 0, failed: 0, linked: 0 };
  const listId = await sp.ensureList(def);
  const [items, rows] = await Promise.all([sp.items(listId), db.rows(def.table)]);
  const byAppId = new Map<string, SpItem>();
  const byKey = new Map<string, SpItem>();
  for (const it of items) {
    if (it.fields.AppId) byAppId.set(String(it.fields.AppId), it);
    else if (def.naturalKey) byKey.set(String(it.fields[def.fields[def.naturalKey]] ?? ''), it);
  }
  for (const row of rows) {
    try {
      const biz = businessFields(def, row);
      const hash = hashFields(biz);
      const version = row.version ?? 1;
      let item = byAppId.get(row.id);
      if (!item && def.naturalKey) {
        const linked = byKey.get(String(row[def.naturalKey] ?? ''));
        if (linked) {
          // an item typed in by hand for an existing row: adopt it instead of creating a duplicate
          await sp.update(listId, linked.id, { AppId: row.id, AppVersion: version, AppHash: hashFields(businessFields(def, row)), AppSource: 'app' }, linked.etag);
          await db.setItemId(def.table, row.id, linked.id);
          byKey.delete(String(row[def.naturalKey] ?? ''));
          sum.linked++;
          await db.log({ list_name: def.list, direction: 'push', record_id: row.id, status: 'success', error: 'linked existing item (no duplicate created)' });
          continue;
        }
      }
      if (!item) {
        const created = await sp.create(listId, { ...biz, Title: biz.Title ?? String(row.np_number ?? row.id), AppId: row.id, AppVersion: version, AppHash: hash, AppSource: 'app' });
        await db.setItemId(def.table, row.id, created.id);
        sum.created++;
        await db.log({ list_name: def.list, direction: 'push', record_id: row.id, status: 'success' });
        continue;
      }
      const spBiz = Object.fromEntries(Object.values(def.fields).map((f) => [f, item!.fields[f] ?? null]));
      const spDirty = hashFields(spBiz) !== String(item.fields.AppHash ?? '');
      const dbChanged = version > Number(item.fields.AppVersion ?? 0);

      if (dbChanged && spDirty) {
        sum.conflicts++;
        await db.log({ list_name: def.list, direction: 'push', record_id: row.id, status: 'conflict', error: 'changed in both the app and SharePoint since the last sync — neither side was overwritten', conflict: { app: biz, sharepoint: spBiz, app_version: version, synced_version: item.fields.AppVersion ?? null } });
        continue;
      }
      if (dbChanged) {
        await sp.update(listId, item.id, { ...biz, AppVersion: version, AppHash: hash, AppSource: 'app' }, item.etag);
        sum.updated++;
        await db.log({ list_name: def.list, direction: 'push', record_id: row.id, status: 'success' });
        continue;
      }
      if (spDirty && def.pullable.length) {
        const patch: Record<string, unknown> = {};
        for (const col of def.pullable) {
          const f = def.fields[col];
          if (item.fields[f] !== undefined && (item.fields[f] ?? null) !== (row[col] ?? null)) patch[col] = item.fields[f];
        }
        if (Object.keys(patch).length === 0) {
          // SharePoint-only edit of a read-only field: report, don't apply
          await db.log({ list_name: def.list, direction: 'pull', record_id: row.id, status: 'skipped', error: 'edit of a read-only field in SharePoint ignored' });
          sum.unchanged++;
          continue;
        }
        const r = await db.updateIfVersion(def.table, row.id, version, { ...patch, update_source: 'sharepoint' });
        if (!r.ok) {
          sum.conflicts++;
          await db.log({ list_name: def.list, direction: 'pull', record_id: row.id, status: 'conflict', error: 'row changed in the app while pulling', conflict: { sharepoint: patch } });
          continue;
        }
        const merged = { ...row, ...patch };
        await sp.update(listId, item.id, { AppVersion: r.version ?? version + 1, AppHash: hashFields(businessFields(def, merged)), AppSource: 'sharepoint' }, item.etag);
        sum.pulled++;
        await db.log({ list_name: def.list, direction: 'pull', record_id: row.id, status: 'success' });
        continue;
      }
      sum.unchanged++;
    } catch (e) {
      sum.failed++;
      await db.log({ list_name: def.list, direction: 'push', record_id: row.id, status: 'failed', error: e instanceof Error ? e.message : String(e), attempts: 1 });
    }
  }
  return sum;
}

/* ------------------------------------------------------------------ documents → libraries */
export interface DocApi {
  upload(library: string, folder: string, fileName: string, bytes: ArrayBuffer, mime: string): Promise<string>; // returns webUrl
}
export async function syncDocuments(docs: Array<{ id: string; equipment_id?: string | null; doc_type: string; file_name: string; mime_type?: string | null; storage_path?: string | null; sharepoint_url?: string | null; archived?: boolean }>, npOf: (equipmentId?: string | null) => string, download: (path: string) => Promise<ArrayBuffer | null>, api: DocApi, setUrl: (id: string, url: string) => Promise<void>, log: DbApi['log']): Promise<{ uploaded: number; skipped: number; failed: number }> {
  const out = { uploaded: 0, skipped: 0, failed: 0 };
  for (const d of docs) {
    if (d.sharepoint_url || !d.storage_path) {
      out.skipped++; // already synced (idempotent) or nothing to upload
      continue;
    }
    try {
      const bytes = await download(d.storage_path);
      if (!bytes) throw new Error('file not found in storage');
      const library = d.archived ? 'Archived Reports' : (LIBRARY_BY_DOC_TYPE[d.doc_type] ?? 'Equipment Documents');
      const url = await api.upload(library, npOf(d.equipment_id) || 'unassigned', d.file_name, bytes, d.mime_type ?? 'application/octet-stream');
      await setUrl(d.id, url);
      out.uploaded++;
      await log({ list_name: `Library:${library}`, direction: 'push', record_id: d.id, status: 'success' });
    } catch (e) {
      out.failed++;
      await log({ list_name: 'Documents', direction: 'push', record_id: d.id, status: 'failed', error: e instanceof Error ? e.message : String(e), attempts: 1 });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ Microsoft Graph binding (untested against a live tenant) */
const G = 'https://graph.microsoft.com/v1.0';

export async function graphApi(): Promise<{ sp: SpApi; docs: DocApi; siteId: string }> {
  const token = await graphToken();
  const siteId = env('SHAREPOINT_SITE_ID')!;
  const h = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const call = async (method: string, url: string, body?: unknown, extra: Record<string, string> = {}) => {
    const res = await fetch(url.startsWith('http') ? url : `${G}${url}`, { method, headers: { ...h, ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.status === 412) throw new Error('etag mismatch (item changed in SharePoint)');
    if (!res.ok) throw new Error(`Graph ${method} ${url.slice(0, 80)} → ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.status === 204 ? null : await res.json();
  };
  const colType = (name: string) => (/Date|At$/.test(name) ? { dateTime: { format: 'dateOnly' } } : /Hours|Version/.test(name) ? { number: {} } : name === 'IsCurrent' ? { boolean: {} } : { text: { allowMultipleLines: false, maxLength: 255 } });
  const sp: SpApi = {
    async ensureList(def) {
      const found = (await call('GET', `/sites/${siteId}/lists?$filter=${encodeURIComponent(`displayName eq '${def.list}'`)}&$select=id`)) as { value: Array<{ id: string }> };
      if (found.value[0]) return found.value[0].id;
      const names = [...new Set([...Object.values(def.fields), 'AppId', 'AppVersion', 'AppHash', 'AppSource'])].filter((n) => n !== 'Title');
      const created = (await call('POST', `/sites/${siteId}/lists`, { displayName: def.list, list: { template: 'genericList' }, columns: names.map((n) => ({ name: n, ...colType(n) })) })) as { id: string };
      return created.id;
    },
    async items(listId) {
      const out: SpItem[] = [];
      let url: string | null = `/sites/${siteId}/lists/${listId}/items?$expand=fields&$top=500`;
      while (url) {
        const j = (await call('GET', url)) as { value: Array<{ id: string; '@odata.etag'?: string; fields: Record<string, unknown> }>; '@odata.nextLink'?: string };
        out.push(...j.value.map((v) => ({ id: v.id, etag: v['@odata.etag'], fields: v.fields })));
        url = j['@odata.nextLink'] ?? null;
      }
      return out;
    },
    async create(listId, fields) {
      const j = (await call('POST', `/sites/${siteId}/lists/${listId}/items`, { fields })) as { id: string; '@odata.etag'?: string; fields: Record<string, unknown> };
      return { id: j.id, etag: j['@odata.etag'], fields: j.fields };
    },
    async update(listId, itemId, fields, etag) {
      await call('PATCH', `/sites/${siteId}/lists/${listId}/items/${itemId}/fields`, fields, etag ? { 'If-Match': etag } : {});
    },
  };
  const docs: DocApi = {
    async upload(library, folder, fileName, bytes, mime) {
      const drives = (await call('GET', `/sites/${siteId}/drives?$select=id,name`)) as { value: Array<{ id: string; name: string }> };
      const drive = drives.value.find((d) => d.name === library);
      if (!drive) throw new Error(`document library "${library}" does not exist on the site`);
      const res = await fetch(`${G}/drives/${drive.id}/root:/${encodeURIComponent(folder)}/${encodeURIComponent(fileName)}:/content`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': mime }, body: bytes });
      if (!res.ok) throw new Error(`Graph upload → ${res.status}`);
      return ((await res.json()) as { webUrl: string }).webUrl;
    },
  };
  return { sp, docs, siteId };
}

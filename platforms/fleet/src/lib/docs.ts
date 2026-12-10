import type { Db, EquipmentDocument, Ymd } from '../data/types';
import { daysRemaining } from './tuv';
import type { EquipmentView } from './readiness';

/**
 * The two document "boxes" shown for every equipment (pattern of the safety-cards platform):
 *   registration     → استمارة المعدة
 *   tuv_certificate  → شهادة TUV
 * A box holds the latest non-archived file, its expiry date, the days left and the full history (older / archived files).
 */
export type DocKind = 'registration' | 'tuv_certificate';
export const DOC_KINDS: DocKind[] = ['registration', 'tuv_certificate'];
export const DOC_KIND_LABEL: Record<DocKind, { ar: string; en: string }> = {
  registration: { ar: 'استمارة المعدة', en: 'Equipment registration' },
  tuv_certificate: { ar: 'شهادة TUV', en: 'TUV certificate' },
};

/** Expiry windows used everywhere in the documents UI. */
export type ExpiryState = 'expired' | 'today' | 'd7' | 'd30' | 'valid' | 'no_date';

export function expiryState(days: number | null): ExpiryState {
  if (days === null) return 'no_date';
  if (days < 0) return 'expired';
  if (days === 0) return 'today';
  if (days <= 7) return 'd7';
  if (days <= 30) return 'd30';
  return 'valid';
}

export function expiryText(days: number | null, lang: 'ar' | 'en' = 'ar'): string {
  const ar = lang === 'ar';
  if (days === null) return ar ? 'بلا تاريخ صالح' : 'No valid date';
  if (days < 0) return ar ? `منتهية منذ ${-days} يوم` : `Expired ${-days} d ago`;
  if (days === 0) return ar ? 'ينتهي اليوم' : 'Expires today';
  return ar ? `متبقٍ ${days} يوم` : `${days} d left`;
}

export const EXPIRY_STATE_LABEL: Record<ExpiryState, { ar: string; en: string }> = {
  expired: { ar: 'منتهية', en: 'Expired' },
  today: { ar: 'ينتهي اليوم', en: 'Expires today' },
  d7: { ar: 'خلال 7 أيام', en: 'Within 7 days' },
  d30: { ar: 'من 8 إلى 30 يوماً', en: '8–30 days' },
  valid: { ar: 'سارية', en: 'Valid' },
  no_date: { ar: 'بلا تاريخ صالح', en: 'No valid date' },
};

export interface DocSlot {
  kind: DocKind;
  /** latest active (non-archived) file, if any */
  doc: EquipmentDocument | null;
  /** every file of this kind for the equipment, newest first (archived ones included) */
  history: EquipmentDocument[];
  expiry: Ymd | null;
  days: number | null;
  state: ExpiryState;
  hasFile: boolean;
}

const byNewest = (a: EquipmentDocument, b: EquipmentDocument) => (b.uploaded_at || '').localeCompare(a.uploaded_at || '');

export function groupDocs(db: Pick<Db, 'equipment_documents'>): Map<string, EquipmentDocument[]> {
  const m = new Map<string, EquipmentDocument[]>();
  for (const d of db.equipment_documents) {
    if (!d.equipment_id) continue;
    const l = m.get(d.equipment_id);
    if (l) l.push(d);
    else m.set(d.equipment_id, [d]);
  }
  return m;
}

/**
 * Builds one box. For the TUV certificate the governing expiry date is the current certificate record
 * (imported from Excel or recorded by a reviewer); a file's own expiry is used only when there is no record.
 * A file arriving never changes readiness by itself — that stays in the readiness engine.
 */
export function buildSlot(kind: DocKind, docs: EquipmentDocument[], today: Ymd, view?: Pick<EquipmentView, 'tuv'>): DocSlot {
  const history = docs.filter((d) => d.doc_type === kind).sort(byNewest);
  const active = history.filter((d) => !d.archived);
  const doc = active[0] ?? null;
  let expiry: Ymd | null = null;
  if (kind === 'tuv_certificate' && view) expiry = view.tuv.expiry ?? null;
  if (!expiry) expiry = active.map((d) => d.expiry_date).filter(Boolean).sort().pop() ?? null;
  const days = daysRemaining(expiry, today);
  return { kind, doc, history, expiry, days, state: expiryState(days), hasFile: !!doc };
}

export interface DocSummaryRow {
  kind: DocKind;
  expired: number;
  today: number;
  d7: number;
  d30: number;
  valid: number;
  noDate: number;
  missingFile: number;
}

export function summarizeSlots(slotsByEq: Array<Record<DocKind, DocSlot>>): Record<DocKind, DocSummaryRow> {
  const out = {} as Record<DocKind, DocSummaryRow>;
  for (const k of DOC_KINDS) out[k] = { kind: k, expired: 0, today: 0, d7: 0, d30: 0, valid: 0, noDate: 0, missingFile: 0 };
  for (const s of slotsByEq) {
    for (const k of DOC_KINDS) {
      const r = out[k];
      const st = s[k].state;
      if (st === 'expired') r.expired++;
      else if (st === 'today') r.today++;
      else if (st === 'd7') r.d7++;
      else if (st === 'd30') r.d30++;
      else if (st === 'valid') r.valid++;
      else r.noDate++;
      if (!s[k].hasFile) r.missingFile++;
    }
  }
  return out;
}

/** Quick filters driven by the clickable summary. */
export type DocQuick = `${DocKind}:${'expired' | 'soon' | 'missing' | 'no_date'}` | 'any:expired' | 'any:soon' | 'any:missing';

export function matchesQuick(slots: Record<DocKind, DocSlot>, q: DocQuick | null): boolean {
  if (!q) return true;
  const [k, what] = q.split(':') as [DocKind | 'any', string];
  const kinds = k === 'any' ? DOC_KINDS : [k];
  return kinds.some((kind) => {
    const s = slots[kind];
    if (what === 'expired') return s.state === 'expired';
    if (what === 'soon') return s.state === 'today' || s.state === 'd7' || s.state === 'd30';
    if (what === 'missing') return !s.hasFile;
    if (what === 'no_date') return s.state === 'no_date';
    return true;
  });
}

/* ---------------------------------------------------------------- file checks (shared by browser and server) */

export const MAX_DOC_BYTES = 5 * 1024 * 1024;
export const ALLOWED_DOC_MIME = /^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/;

/** Detects the real type from the first bytes (does not trust the extension or the declared type). */
export function sniffMime(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf';
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
    if (/^(heic|heix|hevc|mif1|msf1|heis)$/.test(brand)) return 'image/heic';
  }
  return null;
}

export function checkDocFile(size: number, head: Uint8Array): { ok: true; mime: string } | { ok: false; error: string } {
  if (!size) return { ok: false, error: 'empty_file' };
  if (size > MAX_DOC_BYTES) return { ok: false, error: 'too_large' };
  const mime = sniffMime(head);
  if (!mime || !ALLOWED_DOC_MIME.test(mime)) return { ok: false, error: 'type_not_allowed' };
  return { ok: true, mime };
}

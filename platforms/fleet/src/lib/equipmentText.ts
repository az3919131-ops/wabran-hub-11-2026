/**
 * Extracts equipment type / manufacturer from the free-text DESCRIPTION column.
 * The original text is always kept by the caller; this only derives helper fields and reports
 * every interpretation it made (typo fixes, unclear tokens) so nothing is changed silently.
 */

const MANUFACTURERS: Record<string, string> = {
  isuzu: 'Isuzu',
  mitsubishi: 'Mitsubishi',
  mercedes: 'Mercedes',
  'mercedes-benz': 'Mercedes-Benz',
  jcb: 'JCB',
  caterpillar: 'Caterpillar',
  hitachi: 'Hitachi',
  komatsu: 'Komatsu',
  volvo: 'Volvo',
  toyota: 'Toyota',
  hino: 'Hino',
  man: 'MAN',
  scania: 'Scania',
  nissan: 'Nissan',
  ford: 'Ford',
  hyundai: 'Hyundai',
  daewoo: 'Daewoo',
  doosan: 'Doosan',
  bobcat: 'Bobcat',
  manitou: 'Manitou',
};

const TYPO_FIXES: Array<[RegExp, string, string]> = [
  [/\blaader\b/gi, 'Loader', 'Laader→Loader'],
  [/\btruncher\b/gi, 'Trencher', 'Truncher→Trencher'],
  [/\bwinsh\b/gi, 'Winch', 'Winsh→Winch'],
];

export interface ParsedDescription {
  type: string;
  manufacturer: string | null;
  notes: string[];
}

function titleCase(s: string): string {
  return s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      if (w.length <= 3 && w === w.toUpperCase() && /[A-Z]/.test(w)) return w;
      return w.replace(/[A-Za-z][A-Za-z']*/, (m) => m.charAt(0).toUpperCase() + m.slice(1).toLowerCase());
    })
    .join(' ');
}

export function parseDescription(descRaw: string | null | undefined): ParsedDescription {
  const notes: string[] = [];
  let text = (descRaw ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return { type: 'Unclassified', manufacturer: null, notes: ['empty description'] };

  for (const [re, to, label] of TYPO_FIXES) {
    if (re.test(text)) {
      text = text.replace(re, to);
      notes.push(`typo normalised: ${label}`);
    }
  }

  let manufacturer: string | null = null;
  let typePart = text;

  // "<type> - <MANUFACTURER>"
  const dash = text.match(/^(.*?)\s*[-–]\s*([A-Za-z][A-Za-z ]*)$/);
  if (dash && MANUFACTURERS[dash[2].trim().toLowerCase()]) {
    manufacturer = MANUFACTURERS[dash[2].trim().toLowerCase()];
    typePart = dash[1].trim();
  }

  // trailing manufacturer without dash: "Wheel saw (Trencher) JCB"
  if (!manufacturer) {
    const words = typePart.split(' ');
    const last = words[words.length - 1]?.toLowerCase();
    if (words.length > 1 && last && MANUFACTURERS[last]) {
      manufacturer = MANUFACTURERS[last];
      typePart = words.slice(0, -1).join(' ');
    }
  }
  // leading manufacturer: "Isuzu Winch Truck"
  if (!manufacturer) {
    const words = typePart.split(' ');
    const first = words[0]?.toLowerCase();
    if (words.length > 1 && first && MANUFACTURERS[first]) {
      manufacturer = MANUFACTURERS[first];
      typePart = words.slice(1).join(' ');
    }
  }

  typePart = typePart.replace(/\s*[-–]\s*(?=\()/g, ' ').replace(/[-–]\s*$/, '').replace(/\s+/g, ' ').trim();

  // brand-like token left inside the type text (e.g. "Backhoe Loader Cat") — flag, don't guess
  const cat = typePart.match(/^(.*?)\s+(Cat|CAT)$/);
  if (cat) {
    notes.push(`token "${cat[2]}" in description — manufacturer/model not confirmed, needs review`);
    typePart = cat[1].trim();
  }
  typePart = typePart.replace(/\s*\(\s*/g, ' (').replace(/\s*\)\s*/g, ') ').replace(/\)\s*$/, ')').replace(/\s+/g, ' ').trim();

  return { type: titleCase(typePart) || 'Unclassified', manufacturer, notes };
}

/** Arabic display names for known canonical types; unknown types fall back to the English name. */
export const TYPE_NAME_AR: Record<string, string> = {
  'Winch Truck': 'شاحنة ونش',
  'Bucket Truck': 'شاحنة سلة رفع',
  'Backhoe Loader': 'باكهو لودر',
  'Wheel Saw (Trencher)': 'منشار عجلة (حفّار خنادق)',
};

export function typeCode(typeName: string): string {
  return typeName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Normalises an NP number: text only, trimmed, never loses leading zeros. */
export function normalizeNp(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(v)) : String(v);
  s = s.trim().replace(/\s+/g, '');
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s;
}

export const DAILY_CHECK_ITEMS = [
  'tires',
  'brakes',
  'lights',
  'hydraulics',
  'oil_level',
  'leaks',
  'safety_devices',
  'fire_extinguisher',
  'seat_belts',
  'lifting_system',
  'attachments',
] as const;
export type DailyCheckItem = (typeof DAILY_CHECK_ITEMS)[number];

/** Default per-type checklists (editable from the Inspections page → stored as inspection_templates). */
export const DEFAULT_CHECKLISTS: Record<string, DailyCheckItem[]> = {
  'Winch Truck': ['tires', 'brakes', 'lights', 'hydraulics', 'oil_level', 'leaks', 'safety_devices', 'fire_extinguisher', 'seat_belts', 'lifting_system'],
  'Bucket Truck': ['tires', 'brakes', 'lights', 'hydraulics', 'oil_level', 'leaks', 'safety_devices', 'fire_extinguisher', 'seat_belts', 'lifting_system'],
  'Backhoe Loader': ['tires', 'brakes', 'lights', 'hydraulics', 'oil_level', 'leaks', 'safety_devices', 'fire_extinguisher', 'seat_belts', 'attachments'],
  'Wheel Saw (Trencher)': ['tires', 'lights', 'hydraulics', 'oil_level', 'leaks', 'safety_devices', 'fire_extinguisher', 'attachments'],
};
export const FALLBACK_CHECKLIST: DailyCheckItem[] = ['tires', 'brakes', 'lights', 'oil_level', 'leaks', 'safety_devices', 'fire_extinguisher', 'seat_belts'];

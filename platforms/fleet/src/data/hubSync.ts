/**
 * Link to the Najran hub (wabran-najran-hub.netlify.app).
 *
 * The hub sign-in (wabran-nav.js → window.WabranAuth) gives a token; with it the whole fleet database
 * is kept in the hub's shared store (key "fleet_db"), files go to the hub file store (scope "fleet"),
 * and a computed per-equipment summary is published as "ds_equipment" for the hub dashboard.
 * Every device, and the platform embedded inside the hub, therefore reads and writes the same data.
 */
export const HUB = 'https://wabran-najran-hub.netlify.app';

export interface HubUser {
  email: string;
  name?: string;
  role?: string;
  access?: Record<string, string>;
}
interface WabranAuthApi {
  ready: Promise<HubUser>;
  user: HubUser | null;
  level?: string;
  headers(): Record<string, string>;
  logout?(): void;
}
declare global {
  interface Window {
    WabranAuth?: WabranAuthApi;
  }
}

let linkedUser: HubUser | null = null;
const listeners = new Set<(on: boolean) => void>();

/** Waits for the hub sign-in (up to `ms`). Resolves null when the hub script is absent or sign-in did not finish. */
export async function hubReady(ms = 15000): Promise<HubUser | null> {
  const a = window.WabranAuth;
  if (!a) return null;
  // ms = 0: wait until the person finishes signing in on the Wabran sign-in screen
  const u = ms > 0 ? await Promise.race([a.ready, new Promise<null>((r) => setTimeout(() => r(null), ms))]) : await a.ready;
  if (u && !linkedUser) {
    linkedUser = u;
    listeners.forEach((f) => f(true));
  }
  return u;
}
export const hubLinked = () => !!linkedUser;
export const hubUser = () => linkedUser;
export function onHubLink(f: (on: boolean) => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}

const headers = (): Record<string, string> => (window.WabranAuth ? window.WabranAuth.headers() : {});

export async function hubGet<T = unknown>(key: string): Promise<T | null> {
  const r = await fetch(`${HUB}/api/data?key=${encodeURIComponent(key)}`, { headers: headers(), cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `hub ${r.status}`);
  return (j.value ?? null) as T | null;
}

export async function hubPut(key: string, value: unknown): Promise<void> {
  const r = await fetch(`${HUB}/api/data?key=${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...headers() },
    body: JSON.stringify(value),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw Object.assign(new Error(j.error || `hub ${r.status}`), { status: r.status, code: j.code as string | undefined, errors: (j.errors ?? []) as Array<{ code: string; np?: string; table?: string }> });
  }
}

/** Raised in the page when the hub refused a save (rules enforced on the server). */
export const GUARD_EVENT = 'fleet-guard-rejected';

/** Uploads a file to the hub file store; returns its id ("fleet/<uuid>"). Max 5 MB. */
export async function hubUpload(file: Blob, name: string, type: string): Promise<string> {
  const r = await fetch(`${HUB}/api/files?scope=fleet&name=${encodeURIComponent(name)}&type=${encodeURIComponent(type || 'application/octet-stream')}`, {
    method: 'PUT',
    headers: { ...headers(), 'content-type': type || 'application/octet-stream' },
    body: file,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `upload ${r.status}`);
  return j.id as string;
}

const urlCache = new Map<string, string>();
export async function hubFileUrl(id: string): Promise<string | null> {
  if (urlCache.has(id)) return urlCache.get(id)!;
  const r = await fetch(`${HUB}/api/files?id=${encodeURIComponent(id)}`, { headers: headers() });
  if (!r.ok) return null;
  const u = URL.createObjectURL(await r.blob());
  urlCache.set(id, u);
  return u;
}

export function dataUrlToBlob(u: string): Blob {
  const [h, b] = u.split(',');
  const mime = (h.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
  const bin = atob(b);
  const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return new Blob([a], { type: mime });
}

/** POST to a hub function with the hub sign-in. */
export async function hubPost<T = unknown>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${HUB}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers() }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `hub ${r.status}`), { status: r.status });
  return j as T;
}

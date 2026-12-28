/**
 * Server-side enforcement in the hub API (netlify/functions/data.mts and files.mts), run against an in-memory Blobs store.
 * Covers: guard rejection over HTTP (Safety Hold), stale revision, driver read scope, viewer read-only,
 * attachment access per file (driver / unlinked file), file type checked by its bytes.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, Map<string, { data: unknown; metadata?: unknown }>>();
vi.mock('../../../node_modules/@netlify/blobs', () => ({
  getStore: (o: { name: string } | string) => {
    const name = typeof o === 'string' ? o : o.name;
    if (!mem.has(name)) mem.set(name, new Map());
    const m = mem.get(name)!;
    return {
      get: async (k: string, opt?: { type?: string }) => {
        const v = m.get(k);
        if (!v) return null;
        return opt?.type === 'json' ? structuredClone(v.data) : v.data;
      },
      getWithMetadata: async (k: string) => (m.has(k) ? { data: m.get(k)!.data, metadata: m.get(k)!.metadata } : null),
      setJSON: async (k: string, v: unknown) => void m.set(k, { data: structuredClone(v) }),
      set: async (k: string, v: unknown, o2?: { metadata?: unknown }) => void m.set(k, { data: v, metadata: o2?.metadata }),
      delete: async (k: string) => void m.delete(k),
    };
  },
}));

(globalThis as unknown as { Netlify: unknown }).Netlify = { env: { get: (k: string) => (k === 'AUTH_SECRET' ? 'x'.repeat(40) : undefined) } };

let data: (r: Request) => Promise<Response>;
let files: (r: Request) => Promise<Response>;
let signToken: (uid: string) => string;
const ORIGIN = 'https://wabran-najran-hub.netlify.app';

const user = (id: string, email: string, role: string, eq: string) => ({ id, email, name: id, role, access: { equipment: eq }, caps: [], active: true, salt: '', hash: '', createdAt: '', updatedAt: '' });
const req = (path: string, tok: string, init: RequestInit = {}) => new Request(ORIGIN + path, { ...init, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });

const NOW = new Date().toISOString();
const baseDb = () => ({
  rev: 1,
  at: NOW,
  tables: {
    equipment: [
      { id: 'e1', np_number: '0880', description: 'CRANE', operational_status: 'maintenance', assigned_driver_id: 'd1', updated_at: NOW },
      { id: 'e2', np_number: '1172', description: 'BOOM', operational_status: 'standby', assigned_driver_id: null, updated_at: NOW },
    ],
    drivers: [{ id: 'd1', full_name: 'Driver One' }],
    users_profiles: [{ id: 'p1', email: 'driver@x.sa', role: 'driver', driver_id: 'd1' }],
    safety_issues: [{ id: 's1', equipment_id: 'e1', severity: 'critical', status: 'open', description: 'brake', reported_at: NOW }],
    equipment_documents: [
      { id: 'doc1', equipment_id: 'e1', doc_type: 'registration', file_name: 'a.png', storage_path: 'hub:fleet/11111111-1111-1111-1111-111111111111', uploaded_at: NOW },
      { id: 'doc2', equipment_id: 'e2', doc_type: 'registration', file_name: 'b.png', storage_path: 'hub:fleet/22222222-2222-2222-2222-222222222222', uploaded_at: NOW },
    ],
    tuv_certificates: [],
    pending_approvals: [],
    audit_logs: [],
  },
  tomb: {},
});
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3]);

beforeAll(async () => {
  // hub (Netlify Functions) sources live outside this app's tsconfig: loaded by path so only vitest compiles them
  const hub = (f: string) => import(/* @vite-ignore */ new URL(`../../../netlify/${f}`, import.meta.url).pathname);
  data = (await hub('functions/data.mts')).default;
  files = (await hub('functions/files.mts')).default;
  signToken = (await hub('lib/auth.mts')).signToken;
});

beforeEach(() => {
  mem.clear();
  const auth = new Map();
  auth.set('users', { data: { users: [user('ua', 'admin@x.sa', 'admin', 'edit'), user('us', 'sup@x.sa', 'custom', 'edit'), user('uv', 'viewer@x.sa', 'viewer', 'view'), user('ud', 'driver@x.sa', 'custom', 'view')] } });
  mem.set('wabran-auth', auth);
  const hub = new Map();
  hub.set('fleet_db', { data: baseDb() });
  hub.set('fleet_rev', { data: { rev: 1, at: NOW } });
  mem.set('wabran-hub', hub);
  const f = new Map();
  f.set('fleet/11111111-1111-1111-1111-111111111111', { data: PNG.buffer, metadata: { type: 'image/png', name: 'a.png', by: 'sup@x.sa' } });
  f.set('fleet/22222222-2222-2222-2222-222222222222', { data: PNG.buffer, metadata: { type: 'image/png', name: 'b.png', by: 'sup@x.sa' } });
  f.set('fleet/33333333-3333-3333-3333-333333333333', { data: PNG.buffer, metadata: { type: 'image/png', name: 'c.png', by: 'sup@x.sa' } });
  mem.set('wabran-files', f);
});

const put = (tok: string, v: unknown) => data(req('/api/data?key=fleet_db', tok, { method: 'PUT', body: JSON.stringify(v) }));

describe('hub /api/data fleet_db', () => {
  it('rejects, over HTTP, a write that sets a Safety-Hold equipment to ready — even for the admin', async () => {
    const v = baseDb();
    v.rev = 2;
    (v.tables.equipment[0] as Record<string, unknown>).operational_status = 'available';
    (v.tables.equipment[0] as Record<string, unknown>).updated_at = new Date().toISOString();
    const r = await put(signToken('ua'), v);
    expect(r.status).toBe(409);
    const j = await r.json();
    expect(j.code).toBe('GUARD');
    expect(j.errors[0].code).toBe('SAFETY_HOLD');
    const stored = mem.get('wabran-hub')!.get('fleet_db')!.data as ReturnType<typeof baseDb>;
    expect(stored.tables.equipment[0].operational_status).toBe('maintenance');
  });

  it('accepts a valid write and keeps fleet_rev on the server', async () => {
    const v = baseDb();
    v.rev = 2;
    (v.tables.equipment[1] as Record<string, unknown>).description = 'BOOM TRUCK';
    const r = await put(signToken('us'), v);
    expect(r.status).toBe(200);
    expect((mem.get('wabran-hub')!.get('fleet_rev')!.data as { rev: number }).rev).toBe(2);
    // client writes of fleet_rev are ignored
    const r2 = await data(req('/api/data?key=fleet_rev', signToken('us'), { method: 'PUT', body: JSON.stringify({ rev: 999 }) }));
    expect((await r2.json()).ignored).toBe(true);
    expect((mem.get('wabran-hub')!.get('fleet_rev')!.data as { rev: number }).rev).toBe(2);
  });

  it('refuses a stale copy (no overwrite of newer changes)', async () => {
    const v = baseDb(); // rev 1 = same as stored
    const r = await put(signToken('us'), v);
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe('STALE');
  });

  it('refuses removing an equipment by a non-admin and any write by a viewer', async () => {
    const v = baseDb();
    v.rev = 2;
    v.tables.equipment = v.tables.equipment.slice(0, 1);
    const r = await put(signToken('us'), v);
    expect(r.status).toBe(409);
    expect((await r.json()).errors.some((e: { code: string }) => e.code === 'EQUIPMENT_DELETE_ADMIN_ONLY')).toBe(true);
    const r2 = await put(signToken('uv'), { ...baseDb(), rev: 2 });
    expect(r2.status).toBe(403);
  });

  it('a driver reads only their own equipment', async () => {
    const r = await data(req('/api/data?key=fleet_db', signToken('ud')));
    const j = await r.json();
    expect(j.value.tables.equipment.map((e: { np_number: string }) => e.np_number)).toEqual(['0880']);
    expect(j.value.tables.equipment_documents.map((d: { id: string }) => d.id)).toEqual(['doc1']);
    const all = await (await data(req('/api/data?key=fleet_db', signToken('us')))).json();
    expect(all.value.tables.equipment).toHaveLength(2);
  });

  it('a driver can save a field update for their equipment but not touch another one', async () => {
    const mine = baseDb();
    mine.rev = 2;
    (mine.tables.equipment[0] as Record<string, unknown>).operational_status = 'breakdown';
    (mine.tables.equipment[0] as Record<string, unknown>).operational_status_at = new Date().toISOString();
    expect((await put(signToken('ud'), mine)).status).toBe(200);
    const other = baseDb();
    other.rev = 3;
    (other.tables.equipment[1] as Record<string, unknown>).operational_status = 'breakdown';
    const r = await put(signToken('ud'), other);
    expect(r.status).toBe(409);
    expect((await r.json()).errors[0].code).toBe('DRIVER_SCOPE');
  });
});

describe('hub /api/files fleet scope', () => {
  const get = (id: string, tok: string) => files(req(`/api/files?id=${id}`, tok));
  it('a driver opens attachments of their equipment only', async () => {
    expect((await get('fleet/11111111-1111-1111-1111-111111111111', signToken('ud'))).status).toBe(200);
    expect((await get('fleet/22222222-2222-2222-2222-222222222222', signToken('ud'))).status).toBe(403);
    expect((await get('fleet/22222222-2222-2222-2222-222222222222', signToken('uv'))).status).toBe(200);
  });
  it('a file not linked to any equipment is visible to its uploader (and admin) only', async () => {
    expect((await get('fleet/33333333-3333-3333-3333-333333333333', signToken('uv'))).status).toBe(403);
    expect((await get('fleet/33333333-3333-3333-3333-333333333333', signToken('us'))).status).toBe(200);
    expect((await get('fleet/33333333-3333-3333-3333-333333333333', signToken('ua'))).status).toBe(200);
  });
  it('checks the file bytes: a renamed executable is refused, a real PNG is stored as image/png', async () => {
    const bad = await files(req('/api/files?scope=fleet&name=x.png&type=image/png', signToken('us'), { method: 'PUT', body: new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]), headers: { 'content-type': 'image/png' } }));
    expect(bad.status).toBe(415);
    const ok = await files(req('/api/files?scope=fleet&name=x.png&type=application/octet-stream', signToken('ud'), { method: 'PUT', body: PNG, headers: { 'content-type': 'application/octet-stream' } }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).type).toBe('image/png');
    expect((await files(req('/api/files?scope=fleet&name=x.png', signToken('uv'), { method: 'PUT', body: PNG }))).status).toBe(403);
  });
  it('equipment attachments are not deleted by non-admins', async () => {
    const r = await files(req('/api/files?id=fleet/11111111-1111-1111-1111-111111111111', signToken('us'), { method: 'DELETE' }));
    expect(r.status).toBe(403);
  });
});

describe('hub CORS allowlist', () => {
  const origin = (o: string) => data(new Request(ORIGIN + '/api/data?key=fleet_db', { method: 'OPTIONS', headers: { origin: o } })).then((r) => r.headers.get('access-control-allow-origin'));
  it('allows a live platform and refuses the deleted work orders site', async () => {
    expect(await origin('https://tuvnajran.netlify.app')).toBe('https://tuvnajran.netlify.app');
    expect(await origin('https://work-orders-control-center.netlify.app')).toBeNull();
  });
});

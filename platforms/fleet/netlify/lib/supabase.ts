import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { emptyDb, type Db, type Role, type TableName } from '../../src/data/types';
import { can, type Capability } from '../../src/lib/permissions';
import { env } from './env';

let admin: SupabaseClient | null = null;
/** Service-role client: bypasses RLS. Used only on the server, after the caller has been authenticated/authorised. */
export function adminClient(): SupabaseClient {
  const url = env('SUPABASE_URL') ?? env('VITE_SUPABASE_URL');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new HttpError(503, 'Supabase server credentials are not configured (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)');
  admin ??= createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export interface Caller {
  id: string;
  email: string;
  role: Role;
}

/** Verifies the browser's Supabase JWT and loads the role from users_profiles (never from client claims). */
export async function authenticate(req: Request, need?: Capability): Promise<Caller> {
  const h = req.headers.get('authorization') ?? '';
  const token = h.toLowerCase().startsWith('bearer ') ? h.slice(7) : '';
  if (!token) throw new HttpError(401, 'missing bearer token');
  const sb = adminClient();
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'invalid token');
  const { data: prof } = await sb.from('users_profiles').select('role, active, email').eq('id', data.user.id).maybeSingle();
  if (!prof || !prof.active) throw new HttpError(403, 'no active profile');
  if (need && !can(prof.role as Role, need)) throw new HttpError(403, `role ${prof.role} lacks ${need}`);
  return { id: data.user.id, email: prof.email ?? data.user.email ?? '', role: prof.role as Role };
}

/** Loads the tables the domain logic needs (the same shape the browser uses). */
export async function loadDb(tables: TableName[], opts: { recentDays?: number } = {}): Promise<Db> {
  const sb = adminClient();
  const db = emptyDb();
  const since = new Date(Date.now() - (opts.recentDays ?? 30) * 86_400_000).toISOString();
  await Promise.all(
    tables.map(async (t) => {
      let q = sb.from(t).select('*');
      if (t === 'whatsapp_messages') q = q.gte('sent_at', since).order('sent_at', { ascending: false }).limit(2000);
      if (t === 'equipment_locations') q = q.gte('reported_at', since).limit(5000);
      if (t === 'daily_equipment_status') q = q.gte('status_date', since.slice(0, 10)).limit(5000);
      const { data, error } = await q.limit(5000);
      if (error) throw new HttpError(500, `${t}: ${error.message}`);
      (db as unknown as Record<string, unknown[]>)[t] = data ?? [];
    }),
  );
  return db;
}

export const VIEW_TABLES: TableName[] = ['equipment', 'equipment_types', 'projects', 'sites', 'drivers', 'operators', 'tuv_certificates', 'equipment_documents', 'maintenance_records', 'inspections', 'safety_issues', 'equipment_locations', 'daily_equipment_status', 'system_settings'];

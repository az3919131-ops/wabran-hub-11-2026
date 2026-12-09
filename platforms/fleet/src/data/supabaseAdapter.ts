import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { VersionConflictError, type DataAdapter, type UploadResult } from './adapter';
import { TABLE_NAMES, emptyDb, type Db, type EquipmentDocument, type TableMap, type TableName } from './types';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;
export const BUCKET = 'fleet-documents';

export const supabaseConfigured = Boolean(URL && KEY);

let client: SupabaseClient | null = null;
export function getSupabase(): SupabaseClient {
  if (!supabaseConfigured) throw new Error('Supabase is not configured (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY)');
  client ??= createClient(URL!, KEY!, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}

/** Large, append-heavy tables are loaded newest-first with a cap; everything else is loaded whole. */
const LIMITS: Partial<Record<TableName, { order: string; limit: number }>> = {
  audit_logs: { order: 'at', limit: 1000 },
  whatsapp_messages: { order: 'sent_at', limit: 1000 },
  equipment_locations: { order: 'reported_at', limit: 5000 },
  notification_logs: { order: 'created_at', limit: 1000 },
  sharepoint_sync_logs: { order: 'started_at', limit: 500 },
  equipment_status_history: { order: 'changed_at', limit: 3000 },
  driver_checkins: { order: 'checkin_at', limit: 2000 },
};

export class SupabaseAdapter implements DataAdapter {
  mode = 'supabase' as const;
  auditsAutomatically = true;
  private sb = getSupabase();

  async loadAll(): Promise<Db> {
    const out = emptyDb() as unknown as Record<string, unknown[]>;
    await Promise.all(
      TABLE_NAMES.map(async (t) => {
        const lim = LIMITS[t];
        const rows: unknown[] = [];
        const page = 1000;
        for (let from = 0; ; from += page) {
          let q = this.sb.from(t).select('*');
          if (lim) q = q.order(lim.order, { ascending: false }).range(from, Math.min(from + page - 1, lim.limit - 1));
          else q = q.range(from, from + page - 1);
          const { data, error } = await q;
          // a table the current role may not read simply comes back empty (RLS) — not an error for the app
          if (error) {
            if (/permission denied|row-level security|JWT|relation .* does not exist/i.test(error.message)) break;
            throw new Error(`${t}: ${error.message}`);
          }
          rows.push(...(data ?? []));
          if (!data || data.length < page || (lim && from + page >= lim.limit)) break;
        }
        out[t] = rows;
      }),
    );
    return out as unknown as Db;
  }

  async insert<T extends TableName>(table: T, row: TableMap[T]): Promise<TableMap[T]> {
    const { data, error } = await this.sb.from(table).insert(clean(row)).select().single();
    if (error) throw new Error(error.message);
    return data as TableMap[T];
  }

  async update<T extends TableName>(table: T, row: TableMap[T]): Promise<TableMap[T]> {
    const r = row as unknown as { id: string; version?: number };
    let q = this.sb.from(table).update(clean(row)).eq('id', r.id);
    if (r.version !== undefined) q = q.eq('version', r.version); // optimistic concurrency
    const { data, error } = await q.select();
    if (error) {
      if (/version_conflict/.test(error.message) || error.code === '40001') throw new VersionConflictError(table, r.id);
      throw new Error(error.message);
    }
    if (!data || data.length === 0) throw new VersionConflictError(table, r.id);
    return data[0] as TableMap[T];
  }

  async remove(table: TableName, id: string): Promise<void> {
    const { error } = await this.sb.from(table).delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  async uploadFile(path: string, file: File): Promise<UploadResult> {
    const { error } = await this.sb.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (error) throw new Error(error.message);
    return { storage_path: path, data_url: null };
  }

  async fileUrl(doc: EquipmentDocument): Promise<string | null> {
    if (!doc.storage_path) return doc.data_url ?? null;
    const { data, error } = await this.sb.storage.from(BUCKET).createSignedUrl(doc.storage_path, 300);
    if (error) throw new Error(error.message);
    return data.signedUrl;
  }

  subscribe(onChange: (table: string) => void): () => void {
    const ch = this.sb
      .channel('fleet-changes')
      .on('postgres_changes', { event: '*', schema: 'public' }, (p) => onChange((p as { table: string }).table))
      .subscribe();
    return () => void this.sb.removeChannel(ch);
  }
}

function clean(row: unknown): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row as Record<string, unknown>).filter(([, v]) => v !== undefined));
}

import type { SupabaseClient } from '@supabase/supabase-js';
import type { TableName } from '../../src/data/types';
import { resolveSettings } from '../../src/lib/settings';
import { env } from './env';
import { LISTS, graphApi, syncDocuments, syncList, type DbApi, type SyncSummary } from './sharepoint';

export function supabaseDbApi(sb: SupabaseClient): DbApi {
  return {
    async rows(table: TableName) {
      const { data, error } = await sb.from(table).select('*').limit(5000);
      if (error) throw new Error(`${table}: ${error.message}`);
      return (data ?? []) as never;
    },
    async updateIfVersion(table, id, version, patch) {
      const { data, error } = await sb.from(table).update({ ...patch, version }).eq('id', id).eq('version', version).select('version');
      if (error || !data?.length) return { ok: false };
      return { ok: true, version: (data[0] as { version: number }).version };
    },
    async setItemId(table, id, itemId) {
      // sharepoint_item_id is bookkeeping: written without changing the business version semantics seen by users
      const { data } = await sb.from(table).select('version').eq('id', id).single();
      await sb.from(table).update({ sharepoint_item_id: itemId, version: (data as { version: number } | null)?.version }).eq('id', id);
    },
    async log(l) {
      await sb.from('sharepoint_sync_logs').insert({ list_name: l.list_name, direction: l.direction, record_id: l.record_id ?? null, status: l.status, error: l.error ?? null, attempts: l.attempts ?? 1, started_at: new Date().toISOString(), finished_at: new Date().toISOString(), conflict: l.conflict ?? null, update_source: 'sharepoint-sync' });
    },
  };
}

export function sharepointStatus() {
  const need = ['MICROSOFT_TENANT_ID', 'MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'SHAREPOINT_SITE_ID'];
  const missing = need.filter((k) => !env(k));
  return { configured: missing.length === 0, missing, site_configured: !!env('SHAREPOINT_SITE_ID') };
}

export async function runSharePointSync(sb: SupabaseClient): Promise<{ summary: string; totals: SyncSummary; docs: { uploaded: number; skipped: number; failed: number } }> {
  const st = sharepointStatus();
  const db = supabaseDbApi(sb);
  if (!st.configured) {
    await db.log({ list_name: '*', direction: 'push', status: 'failed', error: `not configured: ${st.missing.join(', ')}` });
    throw new Error(`SharePoint is not configured (${st.missing.join(', ')})`);
  }
  const { data: s } = await sb.from('system_settings').select('*');
  if (!resolveSettings((s ?? []) as never).sharepoint_enabled) throw new Error('SharePoint sync is disabled in Settings');
  const { sp, docs } = await graphApi();
  const totals: SyncSummary = { created: 0, updated: 0, pulled: 0, unchanged: 0, conflicts: 0, failed: 0, linked: 0 };
  for (const def of LISTS) {
    try {
      const r = await syncList(def, sp, db);
      for (const k of Object.keys(totals) as Array<keyof SyncSummary>) totals[k] += r[k];
    } catch (e) {
      totals.failed++;
      await db.log({ list_name: def.list, direction: 'push', status: 'failed', error: e instanceof Error ? e.message : String(e) });
    }
  }
  const { data: eq } = await sb.from('equipment').select('id, np_number');
  const nps = new Map((eq ?? []).map((e: { id: string; np_number: string }) => [e.id, e.np_number]));
  const { data: dd } = await sb.from('equipment_documents').select('*').is('sharepoint_url', null).not('storage_path', 'is', null).limit(200);
  const dres = await syncDocuments((dd ?? []) as never, (id) => nps.get(id ?? '') ?? '', async (path) => (await sb.storage.from('fleet-documents').download(path)).data?.arrayBuffer() ?? null, docs, async (id, url) => void (await sb.from('equipment_documents').update({ sharepoint_url: url }).eq('id', id)), db.log);
  return { summary: `created ${totals.created}, updated ${totals.updated}, pulled ${totals.pulled}, conflicts ${totals.conflicts}, failed ${totals.failed}; files uploaded ${dres.uploaded}`, totals, docs: dres };
}

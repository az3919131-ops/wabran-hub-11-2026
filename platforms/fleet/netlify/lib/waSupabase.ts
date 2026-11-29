import type { SupabaseClient } from '@supabase/supabase-js';
import type { WhatsappMessage, EquipmentDocument } from '../../src/data/types';
import { buildViews } from '../../src/lib/readiness';
import { resolveSettings } from '../../src/lib/settings';
import { normalizePhone, type WaOutboundPayload } from '../../src/lib/whatsapp';
import { env, GRAPH_VERSION } from './env';
import { VIEW_TABLES, loadDb } from './supabase';
import type { WaRepo } from './waHandler';

export async function graphSend(payload: WaOutboundPayload): Promise<{ id?: string; error?: string }> {
  const token = env('WHATSAPP_ACCESS_TOKEN');
  const phone = env('WHATSAPP_PHONE_NUMBER_ID');
  if (!token || !phone) return { error: 'WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID not configured' };
  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION()}/${phone}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const j = (await res.json().catch(() => ({}))) as { messages?: Array<{ id: string }>; error?: { message?: string; code?: number } };
    const id = j.messages?.[0]?.id;
    if (res.ok && id) return { id };
    return { error: `WhatsApp API ${res.status}: ${j.error?.message ?? 'no message id returned'}` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

async function downloadMedia(mediaId: string): Promise<{ bytes: ArrayBuffer; mime: string } | null> {
  const token = env('WHATSAPP_ACCESS_TOKEN');
  if (!token) return null;
  const meta = await fetch(`https://graph.facebook.com/${GRAPH_VERSION()}/${mediaId}`, { headers: { Authorization: `Bearer ${token}` } });
  const mj = (await meta.json().catch(() => ({}))) as { url?: string; mime_type?: string };
  if (!meta.ok || !mj.url) return null;
  const f = await fetch(mj.url, { headers: { Authorization: `Bearer ${token}` } });
  if (!f.ok) return null;
  return { bytes: await f.arrayBuffer(), mime: mj.mime_type ?? 'application/octet-stream' };
}

export function supabaseWaRepo(sb: SupabaseClient): WaRepo {
  const must = (e: { message: string } | null) => {
    if (e) throw new Error(e.message);
  };
  return {
    async insertMessage(row: WhatsappMessage) {
      const { error } = await sb.from('whatsapp_messages').insert(row);
      if (error?.code === '23505') return 'duplicate';
      must(error);
      return 'ok';
    },
    async updateMessageByWaId(waId, patch) {
      must((await sb.from('whatsapp_messages').update(patch).eq('wa_message_id', waId)).error);
    },
    async updateMessageRow(id, patch) {
      must((await sb.from('whatsapp_messages').update(patch).eq('id', id)).error);
    },
    async setEquipmentStatus(equipmentId, to, driverId, note) {
      const { data } = await sb.from('equipment').select('version').eq('id', equipmentId).single();
      // the DB trigger refuses a safety-hold violation and writes the status history
      must((await sb.from('equipment').update({ operational_status: to, last_activity_at: new Date().toISOString(), update_source: 'whatsapp', updated_by: `driver:${driverId}`, version: data?.version }).eq('id', equipmentId).eq('version', data?.version ?? 0)).error);
      await sb.from('equipment_status_history').update({ reason: note }).eq('equipment_id', equipmentId).eq('to_status', to).is('reason', null);
      await sb.from('driver_checkins').insert({ driver_id: driverId, equipment_id: equipmentId, source: 'whatsapp', note: `status:${to}` });
    },
    async insertApproval(row) {
      must((await sb.from('pending_approvals').insert(row)).error);
    },
    async insertLocation(row) {
      must((await sb.from('equipment_locations').insert(row)).error);
      await sb.from('equipment').update({ last_activity_at: new Date().toISOString() }).eq('id', row.equipment_id);
    },
    async upsertPermission(row) {
      must((await sb.from('location_permissions').upsert(row, { onConflict: 'id' })).error);
    },
    async touchDriver(driverId, at) {
      await sb.from('drivers').update({ last_checkin_at: at }).eq('id', driverId);
    },
    async insertDocumentFromMedia(row: EquipmentDocument, mediaId: string) {
      const media = await downloadMedia(mediaId);
      let doc = row;
      if (media) {
        const path = `${row.equipment_id}/${row.id}-${row.file_name.replace(/[^\w.\-]+/g, '_')}`;
        const up = await sb.storage.from('fleet-documents').upload(path, media.bytes, { contentType: media.mime, upsert: false });
        must(up.error);
        doc = { ...row, mime_type: media.mime, size_bytes: media.bytes.byteLength, storage_path: path };
      }
      must((await sb.from('equipment_documents').insert(doc)).error);
    },
    send: graphSend,
    async loadContext(phones) {
      const db = await loadDb([...VIEW_TABLES, 'location_permissions'], {});
      const settings = resolveSettings(db.system_settings);
      const wanted = new Set(phones.map(normalizePhone));
      const driverIds = db.drivers.filter((d) => [d.whatsapp_number, d.mobile_number].some((p) => wanted.has(normalizePhone(p)))).map((d) => d.id);
      const since = new Date(Date.now() - 2 * 86_400_000).toISOString();
      let messages: WhatsappMessage[] = [];
      if (driverIds.length) {
        const { data } = await sb.from('whatsapp_messages').select('*').in('driver_id', driverIds).gte('sent_at', since).order('sent_at', { ascending: false }).limit(500);
        messages = (data ?? []) as WhatsappMessage[];
      }
      return { drivers: db.drivers, views: buildViews(db, settings, new Date()), permissions: db.location_permissions, messages, settings };
    },
  };
}

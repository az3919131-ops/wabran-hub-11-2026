import type { SupabaseClient } from '@supabase/supabase-js';

/** Retention policy: expired location points are deleted, expired WhatsApp message content is scrubbed. */
export async function purgeExpired(sb: SupabaseClient, now = new Date()): Promise<{ locations_deleted: number; messages_scrubbed: number }> {
  const iso = now.toISOString();
  const loc = await sb.from('equipment_locations').delete({ count: 'exact' }).lt('expires_at', iso);
  const msg = await sb.from('whatsapp_messages').update({ body: null, response: null }, { count: 'exact' }).lt('expires_at', iso).or('body.not.is.null,response.not.is.null');
  if (loc.error) throw new Error(loc.error.message);
  if (msg.error) throw new Error(msg.error.message);
  return { locations_deleted: loc.count ?? 0, messages_scrubbed: msg.count ?? 0 };
}

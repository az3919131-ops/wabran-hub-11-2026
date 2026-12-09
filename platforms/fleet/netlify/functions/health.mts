import { healthSnapshot } from '../lib/env';
import { adminClient, authenticate, json } from '../lib/supabase';

/** Configuration presence only (booleans — never values). Requires a signed-in user when Supabase is configured. */
export default async (req: Request): Promise<Response> => {
  const snap = healthSnapshot();
  if (snap.supabase) {
    try {
      await authenticate(req);
    } catch (e) {
      return json(401, { error: e instanceof Error ? e.message : 'unauthorised' });
    }
    const { data } = await adminClient().from('whatsapp_messages').select('sent_at').eq('direction', 'inbound').order('sent_at', { ascending: false }).limit(1);
    return json(200, { ...snap, whatsapp: { ...snap.whatsapp, last_inbound_at: data?.[0]?.sent_at ?? null } });
  }
  return json(200, snap);
};

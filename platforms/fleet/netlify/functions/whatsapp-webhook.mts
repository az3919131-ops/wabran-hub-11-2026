import { env } from '../lib/env';
import { adminClient, HttpError, json } from '../lib/supabase';
import { handleWebhookPost } from '../lib/waHandler';
import { supabaseWaRepo } from '../lib/waSupabase';

/** Meta WhatsApp Cloud API webhook: GET = subscription handshake, POST = signed event delivery. */
export default async (req: Request): Promise<Response> => {
  if (req.method === 'GET') {
    const u = new URL(req.url);
    const ok = u.searchParams.get('hub.mode') === 'subscribe' && !!env('WHATSAPP_VERIFY_TOKEN') && u.searchParams.get('hub.verify_token') === env('WHATSAPP_VERIFY_TOKEN');
    return ok ? new Response(u.searchParams.get('hub.challenge') ?? '', { status: 200 }) : new Response('forbidden', { status: 403 });
  }
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });

  const raw = await req.text(); // the signature is over the exact raw bytes
  try {
    const out = await handleWebhookPost({ rawBody: raw, signature: req.headers.get('x-hub-signature-256'), appSecret: env('META_APP_SECRET'), repo: supabaseWaRepo(adminClient()), now: new Date() });
    if (out.status === 401) return new Response('invalid signature', { status: 401 });
    if (out.errors.length && out.processed === 0) return json(500, { error: 'processing failed', detail: out.errors.slice(0, 3) }); // lets Meta retry; duplicates are harmless
    return json(200, { processed: out.processed, duplicates: out.duplicates });
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message });
    return json(500, { error: e instanceof Error ? e.message : String(e) });
  }
};

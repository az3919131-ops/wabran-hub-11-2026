import { blobKv } from '../lib/blobKv';
import { AuthError, confirmReset } from '../lib/ownerAuth';

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  const b = (await req.json().catch(() => ({}))) as { token?: string; password?: string };
  try {
    await confirmReset({ kv: blobKv(), token: String(b.token ?? ''), password: String(b.password ?? ''), now: new Date() });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    const status = e instanceof AuthError ? e.status : 500;
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), { status, headers: { 'Content-Type': 'application/json' } });
  }
};

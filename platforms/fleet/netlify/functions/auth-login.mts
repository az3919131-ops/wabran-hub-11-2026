import { loginCheck } from '../lib/ownerAuth';
import { blobKv } from '../lib/blobKv';

/** Local-mode owner sign-in. The password may have been changed through "forgot password", so the stored hash wins. */
export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  const b = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  const ok = await loginCheck(blobKv(), String(b.email ?? ''), String(b.password ?? ''));
  return new Response(JSON.stringify({ ok }), { status: ok ? 200 : 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
};

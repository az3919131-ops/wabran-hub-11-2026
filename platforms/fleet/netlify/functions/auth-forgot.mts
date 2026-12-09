import { env } from '../lib/env';
import { sendMail } from '../lib/mailer';
import { blobKv } from '../lib/blobKv';
import { AuthError, requestReset } from '../lib/ownerAuth';

/** "Forgot password": e-mails a one-time link to the owner address only. No caller-supplied recipient. */
export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  const owner = env('OWNER_EMAIL') ?? 'az3919131@gmail.com';
  try {
    const base = env('APP_BASE_URL') ?? new URL(req.url).origin;
    const r = await requestReset({ kv: blobKv(), mailer: sendMail, now: new Date(), baseUrl: base, ownerEmail: owner });
    return new Response(JSON.stringify({ sent: true, provider_message_id: r.id }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    const status = e instanceof AuthError ? e.status : 500;
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), { status, headers: { 'Content-Type': 'application/json' } });
  }
};

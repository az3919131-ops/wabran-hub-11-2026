/**
 * Owner sign-in + "forgot password" for the Supabase-less (local) mode.
 * State lives in Netlify Blobs behind a tiny KV interface so the logic is unit-testable.
 *  - The reset e-mail goes ONLY to the configured owner address (never to an address supplied by the caller).
 *  - Reset tokens are random, single-use, expire in 30 minutes, and only their SHA-256 is stored.
 *  - A new password is stored as a salted PBKDF2 hash; the old/built-in password stops working everywhere the function is reachable.
 */
import { DEFAULT_CRED, checkPassword, isOwnerEmail, makeCredential, passwordPolicyError, type Credential } from '../../src/lib/localAuth';
import type { Mailer } from './mailer';

export interface KV {
  get(key: string): Promise<unknown | null>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

export const RESET_TTL_MS = 30 * 60_000;
export const RESET_COOLDOWN_MS = 60_000;
export class AuthError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const newToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function currentCredential(kv: KV): Promise<Credential> {
  return ((await kv.get('owner-credential')) as Credential | null) ?? DEFAULT_CRED;
}

export async function loginCheck(kv: KV, email: string, password: string): Promise<boolean> {
  if (!isOwnerEmail(email)) return false;
  return checkPassword(password, await currentCredential(kv));
}

export async function requestReset(opts: { kv: KV; mailer: Mailer; now: Date; baseUrl: string; ownerEmail: string }): Promise<{ sent: true; id: string }> {
  const last = (await opts.kv.get('reset-last')) as { at: number } | null;
  if (last && opts.now.getTime() - last.at < RESET_COOLDOWN_MS) throw new AuthError(429, 'wait a minute before requesting another reset e-mail');
  const token = newToken();
  const key = `reset-token:${await sha256(token)}`;
  await opts.kv.set(key, { expires: opts.now.getTime() + RESET_TTL_MS });
  await opts.kv.set('reset-last', { at: opts.now.getTime() });
  const link = `${opts.baseUrl.replace(/\/$/, '')}/?reset=${token}`;
  const res = await opts.mailer({
    to: opts.ownerEmail,
    subject: 'إعادة تعيين كلمة المرور — SMART FLEET',
    html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif"><p>طُلب إعادة تعيين كلمة مرور منصة المعدات SMART FLEET & EQUIPMENT CONTROL CENTER.</p><p><a href="${link}" style="background:#142B45;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">تعيين كلمة مرور جديدة</a></p><p style="font-size:12px;color:#555">الرابط صالح 30 دقيقة ويُستخدم مرة واحدة. إن لم تطلب ذلك فتجاهل الرسالة.</p><p style="font-size:12px">Project Manager Eng. Ahmed Zahran</p></div>`,
    text: `رابط إعادة تعيين كلمة المرور (صالح 30 دقيقة، مرة واحدة): ${link}\nProject Manager Eng. Ahmed Zahran`,
  });
  if (!res.ok || !res.id) {
    await opts.kv.delete(key); // nothing was delivered → the token must not stay valid
    await opts.kv.delete('reset-last');
    throw new AuthError(502, res.error ?? 'e-mail provider returned no message id');
  }
  return { sent: true, id: res.id };
}

export async function confirmReset(opts: { kv: KV; token: string; password: string; now: Date }): Promise<void> {
  const pe = passwordPolicyError(opts.password);
  if (pe) throw new AuthError(400, pe === 'short' ? 'password must be at least 8 characters' : 'password must contain letters and digits');
  if (!/^[0-9a-f]{64}$/.test(opts.token)) throw new AuthError(400, 'invalid reset link');
  const key = `reset-token:${await sha256(opts.token)}`;
  const rec = (await opts.kv.get(key)) as { expires: number } | null;
  if (!rec || rec.expires < opts.now.getTime()) {
    if (rec) await opts.kv.delete(key);
    throw new AuthError(410, 'reset link expired or already used');
  }
  await opts.kv.delete(key); // single use
  await opts.kv.set('owner-credential', await makeCredential(opts.password));
}

/**
 * Convenience sign-in for LOCAL mode only (no shared database). The password is stored as a salted PBKDF2-SHA256 hash,
 * never in clear text. This gate is cosmetic protection for a browser-local demo: anyone can read the JS bundle and
 * brute-force a hash offline, and the data lives in each visitor's own browser anyway. Real access control = Supabase Auth + RLS.
 */
const SALT = '99dcc90296624d500c7a8d49033eaf08';
const HASH = '469d2ca1e1514816db2be9fb8e416983586a267b58703c333e7954ef99b35390';
const ITER = 210000;
/** Accepted identifiers (lower-case). The second form tolerates a missing "@". */
const EMAILS = ['az39191312@gmail.com', 'az39191312gmail.com'];

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string) => new Uint8Array(s.match(/../g)!.map((h) => parseInt(h, 16)));

export async function verifyLocalAdmin(email: string, password: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if (!EMAILS.includes(e) || !crypto?.subtle) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(SALT), iterations: ITER }, key, 256);
  const got = hex(bits);
  let diff = got.length ^ HASH.length;
  for (let i = 0; i < Math.min(got.length, HASH.length); i++) diff |= got.charCodeAt(i) ^ HASH.charCodeAt(i);
  return diff === 0;
}

export const LOCAL_ADMIN_NAME = 'Eng. Ahmed Zahran';
export const LOCAL_ADMIN_EMAIL = 'az39191312@gmail.com';

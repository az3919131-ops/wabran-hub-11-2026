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

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string) => new Uint8Array(s.match(/../g)!.map((h) => parseInt(h, 16)));

export interface Credential {
  salt: string;
  hash: string;
  iter: number;
}
export const DEFAULT_CRED: Credential = { salt: SALT, hash: HASH, iter: ITER };

export async function derive(password: string, saltHex: string, iter: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: iter }, key, 256));
}

const ctEq = (a: string, b: string) => {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.min(a.length, b.length); i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

export async function checkPassword(password: string, cred: Credential): Promise<boolean> {
  return ctEq(await derive(password, cred.salt, cred.iter), cred.hash);
}

export async function makeCredential(password: string): Promise<Credential> {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await derive(password, salt, ITER), iter: ITER };
}

export function isOwnerEmail(email: string): boolean {
  return EMAILS.includes(email.trim().toLowerCase());
}

/** At least 8 characters with a letter and a digit. Returns an error key or null. */
export function passwordPolicyError(pw: string): 'short' | 'weak' | null {
  if (pw.length < 8) return 'short';
  if (!/[A-Za-z\u0600-\u06FF]/.test(pw) || !/\d/.test(pw)) return 'weak';
  return null;
}

/** Offline / built-in check (used only when the auth function is unreachable). */
export async function verifyLocalAdmin(email: string, password: string): Promise<boolean> {
  if (!isOwnerEmail(email) || !crypto?.subtle) return false;
  return checkPassword(password, DEFAULT_CRED);
}

export const LOCAL_ADMIN_NAME = 'Eng. Ahmed Zahran';
export const LOCAL_ADMIN_EMAIL = 'az39191312@gmail.com';
export const RESET_MAIL_TO = 'az3919131@gmail.com';

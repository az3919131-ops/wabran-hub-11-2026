import { describe, expect, it } from 'vitest';
import { AuthError, RESET_COOLDOWN_MS, RESET_TTL_MS, confirmReset, currentCredential, loginCheck, requestReset, type KV } from '../netlify/lib/ownerAuth';
import type { MailMessage } from '../netlify/lib/mailer';
import { DEFAULT_CRED, checkPassword, isOwnerEmail, makeCredential, passwordPolicyError, verifyLocalAdmin } from '../src/lib/localAuth';

const mem = (): KV & { data: Map<string, unknown> } => {
  const data = new Map<string, unknown>();
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v), delete: async (k) => void data.delete(k) };
};
const OWNER = 'az3919131@gmail.com';
const NOW = new Date('2026-12-10T09:00:00Z');
const okMail = () => {
  const sent: MailMessage[] = [];
  return { sent, fn: async (m: MailMessage) => { sent.push(m); return { ok: true, id: 'resend-1' }; } };
};
const tokenOf = (m: MailMessage) => m.text.match(/reset=([0-9a-f]{64})/)![1];
const base = { baseUrl: 'https://x', ownerEmail: OWNER };

describe('owner sign-in & forgot password', () => {
  it('knows the owner identifiers and rejects others', async () => {
    expect(isOwnerEmail('AZ39191312@gmail.com')).toBe(true);
    expect(isOwnerEmail('someone@else.com')).toBe(false);
    expect(await verifyLocalAdmin('az39191312@gmail.com', 'definitely-wrong')).toBe(false);
    expect(await verifyLocalAdmin('x@y.com', 'whatever')).toBe(false);
    expect(await loginCheck(mem(), 'az39191312@gmail.com', 'wrong')).toBe(false);
  });

  it('sends the reset link only to the owner address; the token is stored hashed; success needs a provider id', async () => {
    const kv = mem();
    const mail = okMail();
    const r = await requestReset({ kv, mailer: mail.fn, now: NOW, ...base, baseUrl: 'https://tuvnajran.netlify.app/' });
    expect(r).toEqual({ sent: true, id: 'resend-1' });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].to).toBe(OWNER);
    expect(mail.sent[0].html).toContain('https://tuvnajran.netlify.app/?reset=');
    const stored = [...kv.data.keys()].find((k) => k.startsWith('reset-token:'))!;
    expect(stored).not.toContain(tokenOf(mail.sent[0]));
  });

  it('provider failure → error, nothing claimed sent, token invalidated, immediate retry allowed', async () => {
    const kv = mem();
    await expect(requestReset({ kv, mailer: async () => ({ ok: false, error: 'Resend 403: domain not verified' }), now: NOW, ...base })).rejects.toMatchObject({ status: 502 });
    expect([...kv.data.keys()].filter((k) => k.startsWith('reset-'))).toHaveLength(0);
    const mail = okMail();
    await requestReset({ kv, mailer: mail.fn, now: NOW, ...base });
    expect(mail.sent).toHaveLength(1);
    await expect(requestReset({ kv: mem(), mailer: async () => ({ ok: true }), now: NOW, ...base })).rejects.toBeInstanceOf(AuthError); // ok without an id is not delivery
  });

  it('rate-limits repeated requests', async () => {
    const kv = mem();
    const mail = okMail();
    await requestReset({ kv, mailer: mail.fn, now: NOW, ...base });
    await expect(requestReset({ kv, mailer: mail.fn, now: new Date(NOW.getTime() + 10_000), ...base })).rejects.toMatchObject({ status: 429 });
    await requestReset({ kv, mailer: mail.fn, now: new Date(NOW.getTime() + RESET_COOLDOWN_MS + 1), ...base });
    expect(mail.sent).toHaveLength(2);
  });

  it('a reset replaces the credential everywhere: new password works, the built-in one is superseded, the token is single-use', async () => {
    const kv = mem();
    const mail = okMail();
    await requestReset({ kv, mailer: mail.fn, now: NOW, ...base });
    const token = tokenOf(mail.sent[0]);
    expect((await currentCredential(kv)).hash).toBe(DEFAULT_CRED.hash);
    await confirmReset({ kv, token, password: 'NewPass2026x', now: new Date(NOW.getTime() + 60_000) });
    expect((await currentCredential(kv)).hash).not.toBe(DEFAULT_CRED.hash);
    expect(await loginCheck(kv, 'az39191312@gmail.com', 'NewPass2026x')).toBe(true);
    expect(await loginCheck(kv, 'az39191312@gmail.com', 'NewPass2026y')).toBe(false);
    await expect(confirmReset({ kv, token, password: 'Another2026y', now: NOW })).rejects.toMatchObject({ status: 410 });
    expect(await loginCheck(kv, 'az39191312@gmail.com', 'NewPass2026x')).toBe(true);
  });

  it('expired, malformed, unknown and weak-password requests are refused', async () => {
    const kv = mem();
    const mail = okMail();
    await requestReset({ kv, mailer: mail.fn, now: NOW, ...base });
    const token = tokenOf(mail.sent[0]);
    await expect(confirmReset({ kv, token: 'abc', password: 'NewPass2026x', now: NOW })).rejects.toMatchObject({ status: 400 });
    await expect(confirmReset({ kv, token: '0'.repeat(64), password: 'NewPass2026x', now: NOW })).rejects.toMatchObject({ status: 410 });
    await expect(confirmReset({ kv, token, password: 'short1', now: NOW })).rejects.toMatchObject({ status: 400 });
    await expect(confirmReset({ kv, token, password: 'onlyletters', now: NOW })).rejects.toMatchObject({ status: 400 });
    await expect(confirmReset({ kv, token, password: 'NewPass2026x', now: new Date(NOW.getTime() + RESET_TTL_MS + 1) })).rejects.toMatchObject({ status: 410 });
  });

  it('password policy and hashing helpers', async () => {
    expect(passwordPolicyError('a1')).toBe('short');
    expect(passwordPolicyError('abcdefgh')).toBe('weak');
    expect(passwordPolicyError('abcdefg1')).toBeNull();
    const c = await makeCredential('Secret123');
    expect(await checkPassword('Secret123', c)).toBe(true);
    expect(await checkPassword('Secret124', c)).toBe(false);
    expect((await makeCredential('Secret123')).salt).not.toBe(c.salt);
  });
});

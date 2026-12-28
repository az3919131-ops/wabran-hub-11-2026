/**
 * Hub sign-in and password reset (netlify/functions/auth.mts) against in-memory Blobs and a captured mail provider,
 * plus refusal of anyone who has not signed in on the shared fleet data.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hubAppUser } from '../src/lib/hubIdentity';

const mem = new Map<string, unknown>();
vi.mock('../../../node_modules/@netlify/blobs', () => ({
  getStore: (o: { name: string }) => ({
    get: async (k: string) => structuredClone(mem.get(`${o.name}/${k}`)) ?? null,
    setJSON: async (k: string, v: unknown) => void mem.set(`${o.name}/${k}`, structuredClone(v)),
    set: async (k: string, v: unknown) => void mem.set(`${o.name}/${k}`, v),
    delete: async (k: string) => void mem.delete(`${o.name}/${k}`),
  }),
}));

const MAIN = 'owner.main@test.local';
const ALIAS = 'owner.alias@test.local';
let vars: Record<string, string>;
(globalThis as unknown as { Netlify: unknown }).Netlify = { env: { get: (k: string) => vars[k] } };

let auth: (r: Request, c?: unknown) => Promise<Response>;
let data: (r: Request) => Promise<Response>;
let hashPassword: (pw: string) => { salt: string; hash: string };
let mails: Array<{ to: string[]; html: string }>;
let mailStatus: number;
let ip = 0;

const user = (id: string, email: string, role: string, pw: string, active = true) => ({ id, email, name: id, role, access: { equipment: 'view' }, caps: [], active, ...hashPassword(pw), createdAt: '', updatedAt: '' });
const setUsers = (...u: unknown[]) => mem.set('wabran-auth/users', { users: u });
const post = (action: string, body: unknown) => auth(new Request(`https://hub.test/api/auth/${action}`, { method: 'POST', body: JSON.stringify(body) }), { ip: `10.0.0.${++ip}` });
const login = (email: string, password: string) => post('login', { email, password });
const tokenOf = (i = 0) => mails[i].html.match(/#\/reset\/([0-9a-f]{64})/)![1];

beforeAll(async () => {
  const hub = (f: string) => import(/* @vite-ignore */ new URL(`../../../netlify/${f}`, import.meta.url).pathname);
  auth = (await hub('functions/auth.mts')).default as typeof auth;
  data = (await hub('functions/data.mts')).default as typeof data;
  hashPassword = (await hub('lib/auth.mts')).hashPassword;
});
beforeEach(() => {
  vi.useRealTimers();
  mem.clear();
  mails = [];
  mailStatus = 200;
  vars = { AUTH_SECRET: 'x'.repeat(40), RESEND_API_KEY: 'test', OWNER_EMAILS: `${MAIN}, ${ALIAS}` };
  // only the mail provider is reachable; the work-order link made after a sign-in finds nothing
  vi.stubGlobal('fetch', async (url: string, init?: { body: string }) => {
    if (String(url) !== 'https://api.resend.com/emails') throw new Error('offline');
    if (mailStatus === 200) mails.push(JSON.parse(init!.body));
    return new Response('{}', { status: mailStatus });
  });
  setUsers(user('owner', ALIAS, 'admin', 'old-pass1'), user('eng', 'eng@test.local', 'viewer', 'eng-pass1'));
});

describe('owner sign-in', () => {
  it('works with either owner address and only with the right password', async () => {
    for (const e of [MAIN, ALIAS, `  ${MAIN.toUpperCase()} `]) {
      const r = await login(e, 'old-pass1');
      expect(r.status).toBe(200);
      expect((await r.json()).user).toMatchObject({ id: 'owner', role: 'admin' });
      expect((await login(e, 'wrong')).status).toBe(401);
    }
  });
  it('finds the only administrator when the account is under another address, and never guesses between several', async () => {
    setUsers(user('boss', 'other@test.local', 'admin', 'old-pass1'));
    expect((await login(MAIN, 'old-pass1')).status).toBe(200);
    setUsers(user('boss', 'other@test.local', 'admin', 'old-pass1'), user('two', 'two@test.local', 'admin', 'old-pass1'));
    expect((await login(MAIN, 'old-pass1')).status).toBe(401);
  });
  it('gives no alias to other people, and none when OWNER_EMAILS is not set', async () => {
    expect((await login('stranger@test.local', 'old-pass1')).status).toBe(401);
    delete vars.OWNER_EMAILS;
    expect((await login(MAIN, 'old-pass1')).status).toBe(401);
    expect((await login(ALIAS, 'old-pass1')).status).toBe(200);
  });
  it('refuses a disabled account', async () => {
    setUsers(user('owner', ALIAS, 'admin', 'old-pass1', false));
    expect((await login(ALIAS, 'old-pass1')).status).toBe(401);
    expect((await login(MAIN, 'old-pass1')).status).toBe(401);
  });
});

describe('forgot password', () => {
  it('mails the owner link to the main address only, and the new password replaces the old one', async () => {
    expect((await post('forgot', { email: ALIAS })).status).toBe(200);
    expect(mails.map((m) => m.to)).toEqual([[MAIN]]);
    expect(JSON.stringify([...mem.values()])).not.toContain(tokenOf()); // stored hashed
    expect((await post('reset', { token: tokenOf(), password: 'new-pass2' })).status).toBe(200);
    expect((await login(MAIN, 'new-pass2')).status).toBe(200);
    expect((await login(MAIN, 'old-pass1')).status).toBe(401);
    expect((await post('reset', { token: tokenOf(), password: 'third-pass3' })).status).toBe(400); // single use
  });
  it('mails other users at their own address', async () => {
    await post('forgot', { email: 'eng@test.local' });
    expect(mails.map((m) => m.to)).toEqual([['eng@test.local']]);
  });
  it('answers the same for an unknown address and sends nothing', async () => {
    const known = await (await post('forgot', { email: MAIN })).json();
    const unknown = await post('forgot', { email: 'nobody@test.local' });
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toEqual(known);
    expect(mails).toHaveLength(1);
  });
  it('never claims a message was sent without a mail provider', async () => {
    delete vars.RESEND_API_KEY;
    expect((await post('forgot', { email: MAIN })).status).toBe(503);
    expect((await post('forgot', { email: 'nobody@test.local' })).status).toBe(503);
  });
  it('drops the link when the provider refuses it, so a retry works at once', async () => {
    mailStatus = 403;
    expect((await post('forgot', { email: MAIN })).status).toBe(503);
    expect(mem.get('wabran-auth/resets')).toEqual({});
    mailStatus = 200;
    await post('forgot', { email: MAIN });
    expect(mails).toHaveLength(1);
  });
  it('sends one message a minute, and a link expires after 30 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await post('forgot', { email: MAIN });
    await post('forgot', { email: MAIN });
    expect(mails).toHaveLength(1);
    vi.setSystemTime(Date.now() + 61_000);
    await post('forgot', { email: MAIN });
    expect(mails).toHaveLength(2);
    vi.setSystemTime(Date.now() + 31 * 60_000);
    expect((await post('reset', { token: tokenOf(1), password: 'new-pass2' })).status).toBe(400);
    expect((await login(MAIN, 'old-pass1')).status).toBe(200);
  });
});

describe('no entry without signing in', () => {
  it('the shared fleet data refuses a missing or made-up session, for reading and writing', async () => {
    const forged = Buffer.from(JSON.stringify({ uid: 'owner', exp: Date.now() + 1e9 })).toString('base64url') + '.c2ln';
    for (const h of [{}, { authorization: 'Bearer admin' }, { authorization: `Bearer ${forged}` }] as Array<Record<string, string>>) {
      expect((await data(new Request('https://hub.test/api/data?key=fleet_db&login=admin', { headers: h }))).status).toBe(401);
      expect((await data(new Request('https://hub.test/api/data?key=fleet_db', { method: 'PUT', headers: h, body: '{}' }))).status).toBe(401);
    }
  });
  it('the app role comes from the hub account: only a hub administrator is an admin', () => {
    expect(hubAppUser({ email: 'a@x', role: 'admin' }).role).toBe('admin');
    expect(hubAppUser({ email: 'a@x', role: 'pm', access: { equipment: 'edit' } }).role).toBe('fleet_supervisor');
    expect(hubAppUser({ email: 'a@x', role: 'viewer', access: { equipment: 'view' } }).role).toBe('viewer');
    expect(hubAppUser({ email: 'a@x' }).role).toBe('viewer');
  });
});

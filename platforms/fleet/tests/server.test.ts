import { describe, expect, it } from 'vitest';
import type { Db, EquipmentLocation, LocationPermission, NotificationLog, PendingApproval, WhatsappMessage } from '../src/data/types';
import { DEFAULT_SETTINGS, SETTINGS_KEY } from '../src/lib/settings';
import { buildViews } from '../src/lib/readiness';
import { computeSignature, normalizePhone } from '../src/lib/whatsapp';
import { MAX_ATTEMPTS, effectiveRecipient, retryFailed, runScheduled, type LogStore } from '../netlify/lib/reminders';
import type { MailMessage, MailResult } from '../netlify/lib/mailer';
import { handleWebhookPost, type WaRepo } from '../netlify/lib/waHandler';
import { LISTS, hashFields, syncDocuments, syncList, type DbApi, type DbRow, type SpApi, type SpItem } from '../netlify/lib/sharepoint';
import { importTuv, SETTINGS } from './fixtures';

const baseDb = (): Db => JSON.parse(JSON.stringify(importTuv().db));
const withSettings = (db: Db, patch: Record<string, unknown>): Db => {
  const v = { ...DEFAULT_SETTINGS, ...patch, notifications: { ...DEFAULT_SETTINGS.notifications, ...((patch.notifications as object) ?? {}) } };
  db.system_settings = [{ id: SETTINGS_KEY, value: v }];
  return db;
};
const enabled = (db: Db, extra: Record<string, unknown> = {}) => withSettings(db, { admin_alert_email: 'mgr@example.com', admin_alert_email_verified: true, notifications: { email_enabled: true }, ...extra });

class MemStore implements LogStore {
  rows: NotificationLog[] = [];
  async existingKeys(keys: string[]) { return new Set(this.rows.filter((r) => keys.includes(r.dedupe_key)).map((r) => r.dedupe_key)); }
  async insert(row: NotificationLog) { if (this.rows.some((r) => r.dedupe_key === row.dedupe_key)) return false; this.rows.push({ ...row }); return true; }
  async update(id: string, patch: Partial<NotificationLog>) { Object.assign(this.rows.find((r) => r.id === id)!, patch); }
  async failedDue(now: Date) { return this.rows.filter((r) => r.status === 'failed' && (r.next_retry_at ?? '') <= now.toISOString()); }
}
const okMailer = () => { const sent: MailMessage[] = []; return { sent, fn: async (m: MailMessage): Promise<MailResult> => { sent.push(m); return { ok: true, id: `msg-${sent.length}` }; } }; };

describe('email reminders (scheduler)', () => {
  // 08:00 Riyadh on 2027-02-20 = 24 days before 0880/0887/1252 expire (2027-03-16)
  const NOW = new Date('2027-02-20T05:00:00Z');

  it('does nothing until the admin e-mail is valid, verified and e-mail is enabled', async () => {
    const mail = okMailer();
    for (const db of [baseDb(), withSettings(baseDb(), { admin_alert_email: 'a@b.co', admin_alert_email_verified: false, notifications: { email_enabled: true } }), withSettings(baseDb(), { admin_alert_email: 'bad', admin_alert_email_verified: true, notifications: { email_enabled: true } })]) {
      const r = await runScheduled({ db, store: new MemStore(), mailer: mail.fn, now: NOW });
      expect(r.skippedReason).toBeTruthy();
    }
    expect(mail.sent).toHaveLength(0);
    expect(effectiveRecipient(enabled(baseDb())).to).toBe('mgr@example.com');
  });

  it('sends one digest with the tightest reached threshold, then never again (duplicate prevention)', async () => {
    const db = enabled(baseDb());
    const store = new MemStore();
    const mail = okMailer();
    const first = await runScheduled({ db, store, mailer: mail.fn, now: NOW });
    expect(first.sent).toContain('digest:' + first.digestItems);
    const digest = mail.sent.find((m) => m.subject.startsWith('تنبيهات'))!;
    expect(digest.text).toContain('0880');
    expect(store.rows.some((r) => r.dedupe_key.endsWith(':2027-03-16:30'))).toBe(true);
    const n = mail.sent.length;
    const second = await runScheduled({ db, store, mailer: mail.fn, now: NOW });
    expect(second.digestItems).toBe(0);
    expect(mail.sent.length).toBe(n); // nothing new, including reports
    expect(second.duplicates).toBeGreaterThan(0);
    // a successful send is recorded with the provider id
    expect(store.rows.filter((r) => r.status === 'sent').every((r) => r.provider_message_id?.startsWith('msg-'))).toBe(true);
  });

  it('never claims delivery when the provider fails; failed items are retried later and then sent once', async () => {
    const db = enabled(baseDb());
    const store = new MemStore();
    const bad = async (): Promise<MailResult> => ({ ok: false, error: 'Resend 500: boom' });
    const r = await runScheduled({ db, store, mailer: bad, now: NOW });
    expect(r.sent).toHaveLength(0);
    expect(r.failed.length).toBeGreaterThan(0);
    expect(store.rows.every((l) => l.status === 'failed' && l.attempts === 1 && l.error?.includes('boom') && l.next_retry_at)).toBe(true);
    // a provider answering ok WITHOUT an id is not accepted as delivered either
    const noId = new MemStore();
    await runScheduled({ db, store: noId, mailer: async () => ({ ok: true }), now: NOW });
    expect(noId.rows.every((l) => l.status === 'failed')).toBe(true);
    // retry after the back-off window
    const later = new Date(NOW.getTime() + 31 * 60_000);
    const mail = okMailer();
    const rr = await retryFailed({ db, store, mailer: mail.fn, now: later });
    expect(rr.sent).toBeGreaterThan(0);
    expect(store.rows.filter((l) => l.status === 'failed')).toHaveLength(0);
    expect(mail.sent.length).toBeGreaterThan(0);
    const again = await retryFailed({ db, store, mailer: okMailer().fn, now: later });
    expect(again.retried).toBe(0);
  });

  it('stops retrying after the maximum number of attempts', async () => {
    const db = enabled(baseDb());
    const store = new MemStore();
    await runScheduled({ db, store, mailer: async () => ({ ok: false, error: 'x' }), now: NOW });
    store.rows.forEach((r) => (r.attempts = MAX_ATTEMPTS));
    const mail = okMailer();
    const rr = await retryFailed({ db, store, mailer: mail.fn, now: new Date(NOW.getTime() + 3600_000) });
    expect(rr.retried).toBe(0);
    expect(mail.sent).toHaveLength(0);
  });

  it('weekly report only on Sunday and monthly report (with Excel attachment) only on the 1st — Saudi calendar', async () => {
    const run = async (iso: string) => { const mail = okMailer(); await runScheduled({ db: enabled(baseDb(), { notifications: { email_enabled: true, weekly_report: true, monthly_report: true, tuv_expiry: false, missing_documents: false, maintenance: false, driver_updates: false } }), store: new MemStore(), mailer: mail.fn, now: new Date(iso) }); return mail.sent; };
    const wed = await run('2026-12-02T05:00:00Z'); // Wednesday 08:00 Riyadh
    expect(wed.map((m) => m.subject)).toEqual([expect.stringContaining('التقرير اليومي')]);
    const sun = await run('2026-12-06T05:00:00Z'); // Sunday
    expect(sun.some((m) => m.subject.includes('الأسبوعي'))).toBe(true);
    const first = await run('2027-01-01T05:00:00Z'); // 1 Jan, a Friday
    const monthly = first.find((m) => m.subject.includes('الشهري'))!;
    expect(monthly.attachments?.[0].filename).toBe('fleet-report-2027-01.xlsx');
    expect(monthly.attachments![0].content.byteLength).toBeGreaterThan(1000);
    // 22:00 UTC on 31 Dec is already 1 Jan in Riyadh
    const edge = await run('2026-12-31T22:00:00Z');
    expect(edge.some((m) => m.subject.includes('الشهري'))).toBe(true);
  });

  it('respects per-type preferences', async () => {
    const mail = okMailer();
    const db = enabled(baseDb(), { notifications: { email_enabled: true, tuv_expiry: false, missing_documents: false, maintenance: false, driver_updates: false, daily_report: false } });
    const r = await runScheduled({ db, store: new MemStore(), mailer: mail.fn, now: NOW });
    expect(r.digestItems).toBe(0);
    expect(mail.sent).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------------------------------------ WhatsApp webhook end-to-end */
function makeRepo(db: Db) {
  const state = { messages: [] as WhatsappMessage[], locations: [] as EquipmentLocation[], perms: [] as LocationPermission[], approvals: [] as PendingApproval[], statuses: [] as Array<[string, string]>, sent: [] as unknown[], docs: 0, touched: 0 };
  const repo: WaRepo = {
    async insertMessage(row) { if (row.wa_message_id && state.messages.some((m) => m.wa_message_id === row.wa_message_id)) return 'duplicate'; state.messages.push(row); return 'ok'; },
    async updateMessageByWaId(id, patch) { const m = state.messages.find((x) => x.wa_message_id === id); if (m) Object.assign(m, patch); },
    async updateMessageRow(id, patch) { const m = state.messages.find((x) => x.id === id); if (m) Object.assign(m, patch); },
    async setEquipmentStatus(id, to) { state.statuses.push([id, to]); },
    async insertApproval(row) { state.approvals.push(row); },
    async insertLocation(row) { state.locations.push(row); },
    async upsertPermission(row) { const i = state.perms.findIndex((p) => p.id === row.id); if (i >= 0) state.perms[i] = row; else state.perms.push(row); },
    async touchDriver() { state.touched++; },
    async insertDocumentFromMedia() { state.docs++; },
    async send(p) { state.sent.push(p); return { id: `wamid.out${state.sent.length}` }; },
    async loadContext() {
      return { drivers: db.drivers, views: buildViews(db, SETTINGS, new Date('2026-11-29T09:00:00+03:00')), permissions: state.perms, messages: state.messages, settings: SETTINGS };
    },
  };
  return { repo, state };
}
const SECRET = 'app-secret';
const body = (msgs: unknown[], statuses: unknown[] = []) => JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { messages: msgs, statuses } }] }] });
const hook = async (raw: string, repo: WaRepo, secret: string | undefined = SECRET, sig?: string | null) => handleWebhookPost({ rawBody: raw, signature: sig === undefined ? await computeSignature(raw, SECRET) : sig, appSecret: secret, repo, now: new Date('2026-11-29T09:00:00+03:00') });

describe('WhatsApp webhook (signature → matching → consent → approval)', () => {
  const mk = () => {
    const db = baseDb();
    db.drivers = [{ id: 'd1', full_name: 'Ahmad', whatsapp_number: '966555123456', duty_status: 'on_duty', active: true }];
    db.equipment.find((e) => e.np_number === '1172')!.assigned_driver_id = 'd1';
    db.equipment.find((e) => e.np_number === '1339')!.assigned_driver_id = 'd1';
    return db;
  };
  const eq = (db: Db, np: string) => db.equipment.find((e) => e.np_number === np)!;

  it('rejects unsigned, mis-signed and unconfigured requests without touching data', async () => {
    const { repo, state } = makeRepo(mk());
    const raw = body([{ id: 'm1', from: '966555123456', timestamp: '1795000000', type: 'text', text: { body: 'hi' } }]);
    expect((await hook(raw, repo, SECRET, null)).status).toBe(401);
    expect((await hook(raw, repo, SECRET, 'sha256=deadbeef')).status).toBe(401);
    expect((await handleWebhookPost({ rawBody: raw, signature: await computeSignature(raw, SECRET), appSecret: undefined, repo, now: new Date() })).status).toBe(401); // secret not configured → fail closed
    expect((await hook(raw + ' ', repo, SECRET, await computeSignature(raw, SECRET))).status).toBe(401);
    expect(state.messages).toHaveLength(0);
  });

  it('processes a duplicate delivery only once', async () => {
    const db = mk();
    const { repo, state } = makeRepo(db);
    state.perms.push({ id: 'p1', driver_id: 'd1', granted: true, purpose: 'x', scope: 'single_report', channel: 'whatsapp', policy_version: '1', retention_days: 90, visible_to: [], granted_at: '2026-11-01T00:00:00Z' });
    const raw = body([{ id: 'wamid.X1', from: '966555123456', timestamp: '1795000000', type: 'location', location: { latitude: 17.49, longitude: 44.13 } }]);
    // two assigned machines → asks which one instead of guessing
    const a = await hook(raw, repo);
    expect(a.status).toBe(200);
    expect(state.locations).toHaveLength(0);
    expect(JSON.stringify(state.sent)).toContain('pick:');
    const b = await hook(raw, repo);
    expect(b.duplicates).toBe(1);
    expect(state.messages.filter((m) => m.wa_message_id === 'wamid.X1')).toHaveLength(1);
    expect(state.sent).toHaveLength(1);
  });

  it('stores a location only with consent, tagged driver_whatsapp, retention applied', async () => {
    const db = mk();
    eq(db, '1339').assigned_driver_id = null; // single machine
    const { repo, state } = makeRepo(db);
    const loc = (id: string) => body([{ id, from: '0555123456', timestamp: '1795000000', type: 'location', location: { latitude: 17.49, longitude: 44.13 } }]);
    await hook(loc('wamid.L1'), repo);
    expect(state.locations).toHaveLength(0);
    expect(JSON.stringify(state.sent)).toContain('consent:yes');
    expect(JSON.stringify(state.messages)).not.toContain('17.49');
    await hook(body([{ id: 'wamid.C1', from: '966555123456', timestamp: '1795000001', type: 'interactive', interactive: { button_reply: { id: 'consent:yes', title: 'أوافق' } } }]), repo);
    expect(state.perms[0]).toMatchObject({ granted: true, driver_id: 'd1', channel: 'whatsapp' });
    await hook(loc('wamid.L2'), repo);
    expect(state.locations).toHaveLength(1);
    expect(state.locations[0]).toMatchObject({ equipment_id: eq(db, '1172').id, source: 'driver_whatsapp', permission_id: state.perms[0].id });
    await hook(body([{ id: 'wamid.S1', from: '966555123456', timestamp: '1795000002', type: 'text', text: { body: 'إيقاف' } }]), repo);
    await hook(loc('wamid.L3'), repo);
    expect(state.locations).toHaveLength(1); // after withdrawal nothing new is stored
  });

  it('interactive status update: normal → applied; expired TUV → supervisor approval, equipment untouched', async () => {
    const db = mk();
    const { repo, state } = makeRepo(db);
    const reply = (id: string, rid: string) => body([{ id, from: '966555123456', timestamp: '1795000000', type: 'interactive', interactive: { list_reply: { id: rid, title: 't' } } }]);
    await hook(reply('wamid.A', `st:${eq(db, '1172').id}:working`), repo);
    expect(state.statuses).toEqual([[eq(db, '1172').id, 'working']]);
    await hook(reply('wamid.B', `st:${eq(db, '1339').id}:available`), repo);
    expect(state.statuses).toHaveLength(1);
    expect(state.approvals).toHaveLength(1);
    expect(state.approvals[0]).toMatchObject({ status: 'requires_supervisor_review', equipment_id: eq(db, '1339').id, source: 'whatsapp' });
    // a machine that is not theirs is refused
    await hook(reply('wamid.C', `st:${eq(db, '1174').id}:working`), repo);
    expect(state.statuses).toHaveLength(1);
  });

  it('delivery receipts update the matching outbound message', async () => {
    const db = mk();
    const { repo, state } = makeRepo(db);
    state.messages.push({ id: 'o1', wa_message_id: 'wamid.OUT', direction: 'outbound', driver_id: 'd1', message_type: 'text', sent_at: '2026-11-29T05:00:00Z', delivery_status: 'sent' });
    await hook(body([], [{ id: 'wamid.OUT', status: 'read', timestamp: '1795000000', recipient_id: '966555123456' }]), repo);
    expect(state.messages[0].delivery_status).toBe('read');
  });

  it('unknown senders are logged without content and get no reply', async () => {
    const db = mk();
    const { repo, state } = makeRepo(db);
    const r = await hook(body([{ id: 'wamid.U', from: '966500000000', timestamp: '1795000000', type: 'text', text: { body: 'secret' } }]), repo);
    expect(r.unknownSenders).toBe(1);
    expect(state.sent).toHaveLength(0);
    expect(JSON.stringify(state.messages)).not.toContain('secret');
  });
});

/* ------------------------------------------------------------------------------------------------ SharePoint sync engine */
class FakeSp implements SpApi {
  lists = new Map<string, { id: string; items: SpItem[] }>();
  n = 0;
  fail: string | null = null;
  async ensureList(def: { list: string }) { if (!this.lists.has(def.list)) this.lists.set(def.list, { id: `L-${def.list}`, items: [] }); return this.lists.get(def.list)!.id; }
  private l(id: string) { return [...this.lists.values()].find((x) => x.id === id)!; }
  async items(id: string) { return this.l(id).items.map((i) => structuredClone(i)); }
  async create(id: string, fields: Record<string, unknown>) { if (this.fail) throw new Error(this.fail); const it = { id: String(++this.n), etag: '1', fields: { ...fields } }; this.l(id).items.push(it); return structuredClone(it); }
  async update(id: string, itemId: string, fields: Record<string, unknown>, etag?: string) { const it = this.l(id).items.find((i) => i.id === itemId)!; if (etag && it.etag !== etag) throw new Error('etag mismatch'); Object.assign(it.fields, fields); it.etag = String(Number(it.etag) + 1); }
}
class FakeDb implements DbApi {
  tables: Record<string, DbRow[]> = {};
  logs: Array<Parameters<DbApi['log']>[0]> = [];
  async rows(t: string) { return structuredClone(this.tables[t] ?? []); }
  async updateIfVersion(t: string, id: string, version: number, patch: Record<string, unknown>) { const r = this.tables[t].find((x) => x.id === id)!; if (r.version !== version) return { ok: false }; Object.assign(r, patch); r.version = version + 1; return { ok: true, version: r.version }; }
  async setItemId(t: string, id: string, itemId: string) { this.tables[t].find((x) => x.id === id)!.sharepoint_item_id = itemId; }
  async log(l: Parameters<DbApi['log']>[0]) { this.logs.push(l); }
}
const eqDef = LISTS.find((l) => l.list === 'Equipment Master')!;
const seedDb = () => { const d = new FakeDb(); d.tables.equipment = [{ id: 'e1', version: 1, np_number: '0880', sl_number: '05', description: 'Isuzu Bucket Truck', equipment_type: 'Bucket Truck', manufacturer: 'Isuzu', model: null, plate_number: null, operational_status: 'unknown', notes: null }, { id: 'e2', version: 1, np_number: '1172', sl_number: '01', description: 'Isuzu Winch Truck', equipment_type: 'Winch Truck', manufacturer: 'Isuzu', model: null, plate_number: null, operational_status: 'unknown', notes: null }]; return d; };

describe('SharePoint two-way sync', () => {
  it('reads records, creates items with stable AppId, and a second run creates no duplicates', async () => {
    const sp = new FakeSp(); const db = seedDb();
    const a = await syncList(eqDef, sp, db);
    expect(a).toMatchObject({ created: 2, conflicts: 0 });
    expect(sp.lists.get('Equipment Master')!.items.map((i) => i.fields.AppId).sort()).toEqual(['e1', 'e2']);
    expect(sp.lists.get('Equipment Master')!.items[0].fields.NP).toBe('0880'); // leading zero preserved
    expect(db.tables.equipment.every((r) => r.sharepoint_item_id)).toBe(true);
    const b = await syncList(eqDef, sp, db);
    expect(b).toMatchObject({ created: 0, updated: 0, unchanged: 2 });
    expect(sp.lists.get('Equipment Master')!.items).toHaveLength(2);
  });

  it('pushes app updates (version bump) to SharePoint', async () => {
    const sp = new FakeSp(); const db = seedDb();
    await syncList(eqDef, sp, db);
    db.tables.equipment[0].notes = 'checked'; db.tables.equipment[0].version = 2;
    const r = await syncList(eqDef, sp, db);
    expect(r.updated).toBe(1);
    const it = sp.lists.get('Equipment Master')!.items.find((i) => i.fields.AppId === 'e1')!;
    expect(it.fields.Notes).toBe('checked');
    expect(it.fields.AppVersion).toBe(2);
  });

  it('pulls SharePoint edits of editable columns into the app (source = sharepoint), version-guarded', async () => {
    const sp = new FakeSp(); const db = seedDb();
    await syncList(eqDef, sp, db);
    sp.lists.get('Equipment Master')!.items.find((i) => i.fields.AppId === 'e2')!.fields.Notes = 'edited in SP';
    const r = await syncList(eqDef, sp, db);
    expect(r.pulled).toBe(1);
    expect(db.tables.equipment[1]).toMatchObject({ notes: 'edited in SP', update_source: 'sharepoint', version: 2 });
    expect((await syncList(eqDef, sp, db)).unchanged).toBe(2); // settled, no ping-pong
  });

  it('detects a conflict when both sides changed and overwrites neither', async () => {
    const sp = new FakeSp(); const db = seedDb();
    await syncList(eqDef, sp, db);
    db.tables.equipment[0].notes = 'app change'; db.tables.equipment[0].version = 2;
    sp.lists.get('Equipment Master')!.items.find((i) => i.fields.AppId === 'e1')!.fields.Notes = 'sharepoint change';
    const r = await syncList(eqDef, sp, db);
    expect(r.conflicts).toBe(1);
    expect(db.tables.equipment[0].notes).toBe('app change');
    expect(sp.lists.get('Equipment Master')!.items.find((i) => i.fields.AppId === 'e1')!.fields.Notes).toBe('sharepoint change');
    const c = db.logs.find((l) => l.status === 'conflict')!;
    expect(c.conflict).toMatchObject({ app: { Notes: 'app change' }, sharepoint: { Notes: 'sharepoint change' } });
  });

  it('read-only columns edited in SharePoint are ignored (not applied)', async () => {
    const sp = new FakeSp(); const db = seedDb();
    await syncList(eqDef, sp, db);
    sp.lists.get('Equipment Master')!.items[0].fields.OperationalStatus = 'available';
    await syncList(eqDef, sp, db);
    expect(db.tables.equipment[0].operational_status).toBe('unknown');
    expect(db.logs.some((l) => l.status === 'skipped')).toBe(true);
  });

  it('adopts an item typed by hand in SharePoint (same NP) instead of creating a duplicate', async () => {
    const sp = new FakeSp(); const db = seedDb();
    await sp.ensureList(eqDef);
    sp.lists.get('Equipment Master')!.items.push({ id: '99', etag: '1', fields: { NP: '0880', Title: 'manual' } });
    const r = await syncList(eqDef, sp, db);
    expect(r.linked).toBe(1);
    expect(sp.lists.get('Equipment Master')!.items.filter((i) => i.fields.NP === '0880')).toHaveLength(1);
    expect(db.tables.equipment[0].sharepoint_item_id).toBe('99');
  });

  it('a failing write is logged, counted, and a later retry succeeds without duplicates', async () => {
    const sp = new FakeSp(); const db = seedDb();
    sp.fail = 'Graph 503';
    const a = await syncList(eqDef, sp, db);
    expect(a.failed).toBe(2);
    expect(db.logs.filter((l) => l.status === 'failed')[0].error).toContain('503');
    sp.fail = null;
    const b = await syncList(eqDef, sp, db);
    expect(b.created).toBe(2);
    expect(sp.lists.get('Equipment Master')!.items).toHaveLength(2);
  });

  it('never exports location coordinates', () => {
    const l = LISTS.find((x) => x.table === 'equipment_locations')!;
    expect(Object.keys(l.fields)).not.toContain('latitude');
    expect(Object.keys(l.fields)).not.toContain('longitude');
  });

  it('syncs attachments into the right library once (idempotent)', async () => {
    const uploads: string[] = [];
    const docs = [{ id: 'd1', equipment_id: 'e1', doc_type: 'tuv_certificate', file_name: 'cert.pdf', storage_path: 'e1/cert.pdf' }, { id: 'd2', equipment_id: 'e1', doc_type: 'photo', file_name: 'p.jpg', storage_path: 'e1/p.jpg', sharepoint_url: 'https://sp/p.jpg' }, { id: 'd3', equipment_id: 'e1', doc_type: 'other', file_name: 'x.pdf', storage_path: 'missing' }];
    const urls: Record<string, string> = {};
    const log = async () => undefined;
    const out = await syncDocuments(docs, () => '0880', async (p) => (p === 'missing' ? null : new ArrayBuffer(4)), { upload: async (lib, folder, name) => { uploads.push(`${lib}/${folder}/${name}`); return `https://sp/${name}`; } }, async (id, u) => { urls[id] = u; docs.find((d) => d.id === id)!.sharepoint_url = u; }, log);
    expect(uploads).toEqual(['TUV Certificates/0880/cert.pdf']);
    expect(out).toEqual({ uploaded: 1, skipped: 1, failed: 1 });
    expect((await syncDocuments(docs.filter((d) => d.id !== 'd3'), () => '0880', async () => new ArrayBuffer(1), { upload: async () => 'x' }, async () => undefined, log)).uploaded).toBe(0);
  });

  it('hash is stable regardless of key order', () => {
    expect(hashFields({ a: 1, b: null })).toBe(hashFields({ b: null, a: 1 }));
    expect(normalizePhone('0555123456')).toBe('966555123456');
  });
});

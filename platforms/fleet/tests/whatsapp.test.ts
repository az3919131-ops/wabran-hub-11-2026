import { describe, expect, it } from 'vitest';
import { buildViews } from '../src/lib/readiness';
import { computeSignature, matchDriver, normalizePhone, parseWebhook, planInbound, planStatuses, verifySignature, type InboundCtx, type WaInboundMessage } from '../src/lib/whatsapp';
import type { Driver, LocationPermission, WhatsappMessage } from '../src/data/types';
import { importTuv, REF_NOW, SETTINGS } from './fixtures';

const { db } = importTuv();
const drv = (id: string, phone: string): Driver => ({ id, full_name: `Driver ${id}`, whatsapp_number: phone, duty_status: 'on_duty', active: true });
const eq = (np: string) => db.equipment.find((e) => e.np_number === np)!;
const D1 = drv('d1', '0555123456');
const D2 = drv('d2', '+966 56 000 1111');
eq('1172').assigned_driver_id = 'd1';
eq('1174').assigned_driver_id = 'd2';
eq('1099').assigned_driver_id = 'd2';

const ctx = (over: Partial<InboundCtx> = {}): InboundCtx => ({ now: REF_NOW, settings: SETTINGS, drivers: [D1, D2], views: buildViews(db, SETTINGS, REF_NOW), permissions: [], messages: [], knownMessageIds: new Set(), ...over });
const granted = (driver_id: string): LocationPermission => ({ id: 'p-' + driver_id, driver_id, granted: true, purpose: 'x', scope: 'single_report', channel: 'whatsapp', policy_version: '1', retention_days: 90, visible_to: [], granted_at: '2026-11-01T00:00:00Z' });
const msg = (over: Partial<WaInboundMessage>): WaInboundMessage => ({ kind: 'message', id: 'wamid.1', from: '966555123456', timestamp: REF_NOW.toISOString(), type: 'text', ...over });
const kinds = (r: ReturnType<typeof planInbound>) => r.actions.map((a) => a.kind);

describe('webhook signature', () => {
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
  it('accepts a correct HMAC and rejects tampering / missing header / missing secret', async () => {
    const sig = await computeSignature(body, 'topsecret');
    expect(await verifySignature(body, sig, 'topsecret')).toBe(true);
    expect(await verifySignature(body + ' ', sig, 'topsecret')).toBe(false);
    expect(await verifySignature(body, sig, 'other')).toBe(false);
    expect(await verifySignature(body, null, 'topsecret')).toBe(false);
    expect(await verifySignature(body, sig, undefined)).toBe(false);
    expect(await verifySignature(body, 'sha256=00', 'topsecret')).toBe(false);
  });
});

describe('incoming message parsing & driver identity', () => {
  const payload = { object: 'whatsapp_business_account', entry: [{ changes: [{ value: { messages: [
    { id: 'm1', from: '966555123456', timestamp: '1795000000', type: 'location', location: { latitude: 17.49, longitude: 44.13, name: 'Site' } },
    { id: 'm2', from: '966555123456', timestamp: '1795000001', type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'st:x:working', title: 'تعمل' } } },
    { id: 'm3', from: '966555123456', timestamp: '1795000002', type: 'image', image: { id: 'media1', mime_type: 'image/jpeg' } },
    { id: 'm4', from: '1', timestamp: '1', type: 'sticker' },
  ], statuses: [{ id: 'out1', status: 'delivered', timestamp: '1795000003', recipient_id: '966555123456' }] } }] }] };
  it('parses messages and statuses', () => {
    const ev = parseWebhook(payload);
    expect(ev.map((e) => (e.kind === 'message' ? e.type : e.status))).toEqual(['location', 'interactive', 'image', 'other', 'delivered']);
    expect(parseWebhook({ object: 'page' })).toEqual([]);
    expect(parseWebhook(null)).toEqual([]);
  });
  it('normalises Saudi numbers and matches drivers', () => {
    expect(normalizePhone('0555123456')).toBe('966555123456');
    expect(normalizePhone('+966 56 000 1111')).toBe('966560001111');
    expect(normalizePhone('00966555123456')).toBe('966555123456');
    expect(matchDriver('966555123456', [D1, D2])?.id).toBe('d1');
    expect(matchDriver('966560001111', [D1, D2])?.id).toBe('d2');
    expect(matchDriver('966500000000', [D1, D2])).toBeNull();
  });
});

describe('inbound handling', () => {
  it('ignores duplicate webhook deliveries', () => {
    const r = planInbound(msg({}), ctx({ knownMessageIds: new Set(['wamid.1']) }));
    expect(r.duplicate).toBe(true);
    expect(r.actions).toHaveLength(0);
  });
  it('unknown sender: logs a rejection with no content and takes no action', () => {
    const r = planInbound(msg({ from: '966500000000', type: 'location', location: { latitude: 1, longitude: 2 } }), ctx());
    expect(r.unknownSender).toBe(true);
    expect(kinds(r)).toEqual(['insert_message']);
    expect((r.actions[0] as any).row.linked_action).toBe('rejected:unknown_sender');
  });
  it('location WITHOUT consent is not stored; consent is requested', () => {
    const r = planInbound(msg({ type: 'location', location: { latitude: 17.49, longitude: 44.13 } }), ctx());
    expect(kinds(r)).not.toContain('insert_location');
    expect(kinds(r)).toContain('reply');
    expect(JSON.stringify(r.actions)).toContain('consent:yes');
    expect(JSON.stringify(r.actions)).not.toContain('17.49');
  });
  it('consent button grants a permission record with purpose/retention', () => {
    const r = planInbound(msg({ type: 'interactive', reply: { id: 'consent:yes', title: 'أوافق' } }), ctx());
    const p = r.actions.find((a) => a.kind === 'upsert_permission') as any;
    expect(p.row.granted).toBe(true);
    expect(p.row.retention_days).toBe(90);
    expect(p.row.purpose).toBeTruthy();
  });
  it('location WITH consent updates the single assigned equipment with source + retention', () => {
    const r = planInbound(msg({ type: 'location', location: { latitude: 17.49, longitude: 44.13 } }), ctx({ permissions: [granted('d1')] }));
    const l = r.actions.find((a) => a.kind === 'insert_location') as any;
    expect(l.row.equipment_id).toBe(eq('1172').id);
    expect(l.row.source).toBe('driver_whatsapp');
    expect(Date.parse(l.row.expires_at) - REF_NOW.getTime()).toBe(90 * 86_400_000);
  });
  it('revoked consent is honoured', () => {
    const revoked = { ...granted('d1'), revoked_at: '2026-11-20T00:00:00Z', granted: false };
    const r = planInbound(msg({ type: 'location', location: { latitude: 1, longitude: 2 } }), ctx({ permissions: [revoked] }));
    expect(kinds(r)).not.toContain('insert_location');
  });
  it('STOP withdraws consent', () => {
    const r = planInbound(msg({ text: 'إيقاف' }), ctx({ permissions: [granted('d1')] }));
    expect((r.actions.find((a) => a.kind === 'upsert_permission') as any).row.revoked_at).toBeTruthy();
  });
  it('driver with several machines must pick the equipment before a location is applied', () => {
    const r = planInbound(msg({ from: '966560001111', type: 'location', location: { latitude: 17, longitude: 44 } }), ctx({ permissions: [granted('d2')] }));
    expect(kinds(r)).not.toContain('insert_location');
    expect(JSON.stringify(r.actions)).toContain('pick:');
  });
  it('interactive status update: applied when allowed, equipment must be assigned to the sender', () => {
    const ok = planInbound(msg({ type: 'interactive', reply: { id: `st:${eq('1172').id}:working`, title: 'تعمل' } }), ctx());
    expect((ok.actions.find((a) => a.kind === 'set_equipment_status') as any)).toMatchObject({ to: 'working', equipment_id: eq('1172').id });
    const wrong = planInbound(msg({ type: 'interactive', reply: { id: `st:${eq('1174').id}:working`, title: 'تعمل' } }), ctx());
    expect(kinds(wrong)).not.toContain('set_equipment_status');
  });
  it('sensitive update (expired TUV → available) needs supervisor approval, not the driver alone', () => {
    eq('1339').assigned_driver_id = 'd1';
    const r = planInbound(msg({ type: 'interactive', reply: { id: `st:${eq('1339').id}:available`, title: 'متاحة' } }), ctx({ views: buildViews(db, SETTINGS, REF_NOW) }));
    expect(kinds(r)).not.toContain('set_equipment_status');
    expect((r.actions.find((a) => a.kind === 'create_approval') as any).row.status).toBe('requires_supervisor_review');
    eq('1339').assigned_driver_id = null;
  });
  it('attachments are linked to the assigned equipment', () => {
    const r = planInbound(msg({ type: 'image', media: { id: 'media-9', mime: 'image/jpeg' } }), ctx());
    expect((r.actions.find((a) => a.kind === 'insert_document_ref') as any).row.equipment_id).toBe(eq('1172').id);
  });
  it('delivery status updates only apply to logged outbound messages', () => {
    const st = { kind: 'status' as const, id: 'out1', status: 'delivered' as const, timestamp: REF_NOW.toISOString(), recipient: '966555123456' };
    expect(planStatuses(st, { knownMessageIds: new Set() })).toHaveLength(0);
    expect(planStatuses(st, { knownMessageIds: new Set(['out1']) })[0]).toMatchObject({ kind: 'update_message', patch: { delivery_status: 'delivered' } });
  });
});

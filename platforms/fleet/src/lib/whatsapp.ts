/**
 * WhatsApp Business Cloud API — pure logic (no I/O) so it can be unit-tested and shared by the
 * Netlify webhook and the UI. Only the OFFICIAL Cloud API is used; no WhatsApp Web automation.
 *
 * Important platform limits (do not assume otherwise):
 *  - A shared location arrives as a single message. The Cloud API does NOT deliver continuous
 *    "live location" streams, so every location here is a one-off report with its own timestamp.
 *  - A business can send free-form messages only within 24h of the driver's last message; outside
 *    that window an approved template is required.
 */
import type {
  Driver,
  Equipment,
  EquipmentDocument,
  EquipmentLocation,
  LocationPermission,
  OperationalStatus,
  PendingApproval,
  WhatsappMessage,
} from '../data/types';
import { uid } from './id';
import { evaluateTransition, type EquipmentView } from './readiness';
import type { FleetSettings } from './settings';

/* ------------------------------------------------------------------ signature */

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** X-Hub-Signature-256 = "sha256=" + HMAC_SHA256(app_secret, raw_body). Compared in constant time. */
export async function computeSignature(rawBody: string, appSecret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return 'sha256=' + hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
}

export async function verifySignature(rawBody: string, header: string | null | undefined, appSecret: string | undefined): Promise<boolean> {
  if (!appSecret || !header) return false;
  const expected = await computeSignature(rawBody, appSecret);
  if (expected.length !== header.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ header.charCodeAt(i);
  return diff === 0;
}

/* ------------------------------------------------------------------ phone numbers */

/** Normalises to international digits without "+" (Saudi local formats 05XXXXXXXX / 5XXXXXXXX are supported). */
export function normalizePhone(raw: string | null | undefined): string {
  let d = (raw ?? '').replace(/[^\d]/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (/^05\d{8}$/.test(d)) d = '966' + d.slice(1);
  else if (/^5\d{8}$/.test(d)) d = '966' + d;
  return d;
}

export function matchDriver(from: string, drivers: Driver[]): Driver | null {
  const n = normalizePhone(from);
  if (!n) return null;
  return drivers.find((d) => d.active && [d.whatsapp_number, d.mobile_number].some((p) => normalizePhone(p) === n)) ?? null;
}

/* ------------------------------------------------------------------ webhook parsing */

export interface WaInboundMessage {
  kind: 'message';
  id: string;
  from: string;
  timestamp: string; // ISO
  type: 'text' | 'interactive' | 'location' | 'image' | 'document' | 'audio' | 'video' | 'other';
  text?: string;
  reply?: { id: string; title: string };
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  media?: { id: string; mime?: string; caption?: string; filename?: string };
  contextId?: string;
}
export interface WaStatus {
  kind: 'status';
  id: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestamp: string;
  recipient: string;
  error?: string;
}
export type WaEvent = WaInboundMessage | WaStatus;

const tsIso = (s: string | number | undefined): string => new Date((Number(s) || 0) * 1000).toISOString();

/** Extracts messages and delivery statuses from a Meta webhook payload (tolerates unknown shapes). */
export function parseWebhook(payload: any): WaEvent[] {
  const out: WaEvent[] = [];
  if (!payload || payload.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) return out;
  for (const entry of payload.entry) {
    for (const change of entry?.changes ?? []) {
      const v = change?.value;
      if (!v) continue;
      for (const m of v.messages ?? []) {
        if (!m?.id || !m?.from) continue;
        const base = { kind: 'message' as const, id: String(m.id), from: String(m.from), timestamp: tsIso(m.timestamp), contextId: m.context?.id };
        switch (m.type) {
          case 'text':
            out.push({ ...base, type: 'text', text: String(m.text?.body ?? '') });
            break;
          case 'interactive': {
            const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
            out.push({ ...base, type: 'interactive', reply: r ? { id: String(r.id), title: String(r.title ?? '') } : undefined });
            break;
          }
          case 'button':
            out.push({ ...base, type: 'interactive', reply: { id: String(m.button?.payload ?? m.button?.text ?? ''), title: String(m.button?.text ?? '') } });
            break;
          case 'location':
            if (typeof m.location?.latitude === 'number' && typeof m.location?.longitude === 'number') {
              out.push({ ...base, type: 'location', location: { latitude: m.location.latitude, longitude: m.location.longitude, name: m.location.name, address: m.location.address } });
            } else out.push({ ...base, type: 'other' });
            break;
          case 'image':
          case 'document':
          case 'audio':
          case 'video':
            out.push({ ...base, type: m.type, media: { id: String(m[m.type]?.id ?? ''), mime: m[m.type]?.mime_type, caption: m[m.type]?.caption, filename: m[m.type]?.filename } });
            break;
          default:
            out.push({ ...base, type: 'other' });
        }
      }
      for (const s of v.statuses ?? []) {
        if (!s?.id) continue;
        out.push({ kind: 'status', id: String(s.id), status: s.status, timestamp: tsIso(s.timestamp), recipient: String(s.recipient_id ?? ''), error: s.errors?.[0] ? `${s.errors[0].code}: ${s.errors[0].title ?? s.errors[0].message ?? ''}` : undefined });
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ outbound payload builders */

export interface WaOutboundPayload {
  messaging_product: 'whatsapp';
  to: string;
  type: 'text' | 'template' | 'interactive';
  [k: string]: unknown;
}

export const STATUS_OPTIONS: Array<{ status: OperationalStatus; ar: string; en: string }> = [
  { status: 'working', ar: 'تعمل حالياً', en: 'Working now' },
  { status: 'out_of_service', ar: 'متوقفة', en: 'Stopped' },
  { status: 'under_maintenance', ar: 'تحت الصيانة', en: 'Under maintenance' },
  { status: 'under_inspection', ar: 'في انتظار الفحص', en: 'Awaiting inspection' },
  { status: 'available', ar: 'متاحة للعمل', en: 'Available' },
];

export const textMessage = (to: string, body: string): WaOutboundPayload => ({ messaging_product: 'whatsapp', to, type: 'text', text: { body, preview_url: false } });

export function templateMessage(to: string, name: string, params: string[] = [], lang = 'ar'): WaOutboundPayload {
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: { name, language: { code: lang }, components: params.length ? [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: p })) }] : [] },
  };
}

export function statusRequestMessage(to: string, np: string, equipmentId: string, lang: 'ar' | 'en' = 'ar'): WaOutboundPayload {
  const ar = lang === 'ar';
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: ar ? `السلام عليكم، نرجو تحديث حالة المعدة رقم ${np}.` : `Hello, please update the status of equipment ${np}.` },
      action: {
        button: ar ? 'اختر الحالة' : 'Choose status',
        sections: [{ title: ar ? 'حالة المعدة' : 'Equipment status', rows: STATUS_OPTIONS.map((o) => ({ id: `st:${equipmentId}:${o.status}`, title: ar ? o.ar : o.en })) }],
      },
    },
  };
}

export function locationRequestMessage(to: string, lang: 'ar' | 'en' = 'ar'): WaOutboundPayload {
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'location_request_message',
      body: { text: lang === 'ar' ? 'يرجى مشاركة موقعك الحالي لتحديث موقع المعدة المسندة إليك.' : 'Please share your current location to update the location of your assigned equipment.' },
      action: { name: 'send_location' },
    },
  };
}

export const CONSENT_TEXT_AR = (retentionDays: number) =>
  `طلب موافقة على مشاركة الموقع\nالغرض: تحديث موقع المعدة المسندة إليك لأغراض إدارة وتشغيل الأسطول في مشروع نجران.\nما يتم جمعه: الموقع الذي ترسله بنفسك في رسالة واحدة فقط، ولا يتم أي تتبع خفي أو مستمر.\nمدة الاحتفاظ: ${retentionDays} يوماً ثم يُحذف.\nمن يطلع عليه: مسؤولو اللوجستيات ومشرفو الأسطول المخولون.\nيمكنك سحب الموافقة في أي وقت بإرسال كلمة «إيقاف».`;

export function consentRequestMessage(to: string, retentionDays: number): WaOutboundPayload {
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: CONSENT_TEXT_AR(retentionDays) },
      action: { buttons: [{ type: 'reply', reply: { id: 'consent:yes', title: 'أوافق' } }, { type: 'reply', reply: { id: 'consent:no', title: 'لا أوافق' } }] },
    },
  };
}

export function equipmentPickMessage(to: string, pendingId: string, options: Array<{ id: string; np: string; label: string }>): WaOutboundPayload {
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: 'أنت مسؤول عن أكثر من معدة. يرجى تحديد رقم المعدة المقصودة.' },
      action: { button: 'اختر المعدة', sections: [{ title: 'المعدات', rows: options.slice(0, 10).map((o) => ({ id: `pick:${pendingId}:${o.id}`, title: o.np.slice(0, 24), description: o.label.slice(0, 72) })) }] },
    },
  };
}

/** Free-form messages are only allowed inside the 24h customer-service window. */
export function insideServiceWindow(driverId: string, messages: WhatsappMessage[], now: Date): boolean {
  const last = messages.filter((m) => m.driver_id === driverId && m.direction === 'inbound').map((m) => m.sent_at).sort().pop();
  return !!last && now.getTime() - Date.parse(last) < 24 * 3_600_000;
}

/* ------------------------------------------------------------------ inbound state machine */

export interface InboundCtx {
  now: Date;
  settings: FleetSettings;
  drivers: Driver[];
  views: EquipmentView[];
  permissions: LocationPermission[];
  /** Recent messages (any direction) — used for context (what did we last ask this driver?) */
  messages: WhatsappMessage[];
  knownMessageIds: Set<string>;
}

export type WaAction =
  | { kind: 'insert_message'; row: WhatsappMessage }
  | { kind: 'update_message'; wa_message_id: string; patch: Partial<WhatsappMessage> }
  | { kind: 'update_message_row'; id: string; patch: Partial<WhatsappMessage> }
  | { kind: 'set_equipment_status'; equipment_id: string; to: OperationalStatus; driver_id: string; note: string }
  | { kind: 'create_approval'; row: PendingApproval }
  | { kind: 'insert_location'; row: EquipmentLocation }
  | { kind: 'upsert_permission'; row: LocationPermission }
  | { kind: 'touch_driver'; driver_id: string; at: string }
  | { kind: 'insert_document_ref'; row: EquipmentDocument; media_id: string }
  | { kind: 'reply'; payload: WaOutboundPayload; purpose: string; driver_id?: string; equipment_id?: string; linked_action?: string };

export interface InboundResult {
  actions: WaAction[];
  duplicate: boolean;
  unknownSender: boolean;
}

function consentOk(driverId: string, perms: LocationPermission[]): LocationPermission | null {
  const mine = perms.filter((p) => p.driver_id === driverId).sort((a, b) => (b.granted_at ?? b.created_at ?? '').localeCompare(a.granted_at ?? a.created_at ?? ''));
  const latest = mine[0];
  if (!latest || !latest.granted || latest.revoked_at) return null;
  return latest;
}

const STOP_WORDS = ['stop', 'إيقاف', 'ايقاف', 'سحب الموافقة', 'unsubscribe'];

export function planStatuses(ev: WaStatus, ctx: Pick<InboundCtx, 'knownMessageIds'>): WaAction[] {
  if (!ctx.knownMessageIds.has(ev.id)) return []; // status for a message we did not log
  const delivery = ev.status === 'sent' ? 'sent' : ev.status;
  return [{ kind: 'update_message', wa_message_id: ev.id, patch: { delivery_status: delivery, error: ev.error ?? null } }];
}

export function planInbound(ev: WaInboundMessage, ctx: InboundCtx): InboundResult {
  const nowIso = ctx.now.toISOString();
  const actions: WaAction[] = [];
  if (ctx.knownMessageIds.has(ev.id)) return { actions, duplicate: true, unknownSender: false };

  const driver = matchDriver(ev.from, ctx.drivers);
  const retention = new Date(ctx.now.getTime() + ctx.settings.message_retention_days * 86_400_000).toISOString();
  const log = (patch: Partial<WhatsappMessage>): WhatsappMessage => ({
    id: uid(),
    wa_message_id: ev.id,
    direction: 'inbound',
    driver_id: driver?.id ?? null,
    message_type: ev.type,
    sent_at: ev.timestamp,
    delivery_status: 'received',
    expires_at: retention,
    ...patch,
  });

  if (!driver) {
    // Unknown sender: record that something arrived (no content stored), reply nothing. Never act on it.
    actions.push({ kind: 'insert_message', row: log({ body: null, linked_action: 'rejected:unknown_sender', response: null }) });
    return { actions, duplicate: false, unknownSender: true };
  }

  const myEquipment = ctx.views.filter((v) => v.e.assigned_driver_id === driver.id || v.e.assigned_operator_id === driver.id);
  const recent = ctx.messages.filter((m) => m.driver_id === driver.id && Date.parse(m.sent_at) > ctx.now.getTime() - 24 * 3_600_000).sort((a, b) => b.sent_at.localeCompare(a.sent_at));
  const pendingCtx = recent.find((m) => m.direction === 'outbound' && m.linked_action && !m.response)?.linked_action ?? null;
  const hint = pendingCtx?.split(':')[1];
  const reply = (payload: WaOutboundPayload, purpose: string, equipment_id?: string, linked_action?: string) =>
    actions.push({ kind: 'reply', payload, purpose, driver_id: driver.id, equipment_id, linked_action });

  const resolveEquipment = (): { view: EquipmentView | null; needPick: boolean } => {
    if (hint) {
      const h = myEquipment.find((v) => v.e.id === hint) ?? ctx.views.find((v) => v.e.id === hint);
      if (h) return { view: h, needPick: false };
    }
    if (myEquipment.length === 1) return { view: myEquipment[0], needPick: false };
    if (myEquipment.length === 0) return { view: null, needPick: false };
    return { view: null, needPick: true };
  };

  /* --- text --- */
  if (ev.type === 'text') {
    const t = (ev.text ?? '').trim();
    if (STOP_WORDS.includes(t.toLowerCase())) {
      const cur = consentOk(driver.id, ctx.permissions);
      if (cur) actions.push({ kind: 'upsert_permission', row: { ...cur, revoked_at: nowIso, granted: false } });
      actions.push({ kind: 'insert_message', row: log({ body: t, linked_action: 'consent_revoked' }) });
      reply(textMessage(ev.from, 'تم إيقاف مشاركة الموقع وسحب موافقتك. لن يتم استخدام أي موقع بعد الآن.'), 'consent_revoked');
      return { actions, duplicate: false, unknownSender: false };
    }
    const { view } = resolveEquipment();
    actions.push({ kind: 'insert_message', row: log({ body: t, equipment_id: view?.e.id ?? null, linked_action: 'note' }) });
    actions.push({ kind: 'touch_driver', driver_id: driver.id, at: nowIso });
    return { actions, duplicate: false, unknownSender: false };
  }

  /* --- interactive replies --- */
  if (ev.type === 'interactive' && ev.reply) {
    const id = ev.reply.id;
    const base = { body: ev.reply.title, response: id };
    if (id === 'consent:yes' || id === 'consent:no') {
      const granted = id === 'consent:yes';
      actions.push({
        kind: 'upsert_permission',
        row: {
          id: uid(),
          driver_id: driver.id,
          granted,
          purpose: 'تحديث موقع المعدة المسندة للسائق لأغراض إدارة الأسطول',
          scope: 'single_report',
          channel: 'whatsapp',
          policy_version: ctx.settings.policy_version,
          retention_days: ctx.settings.location_retention_days,
          visible_to: ['admin', 'logistics_manager', 'fleet_supervisor'],
          granted_at: granted ? nowIso : null,
          revoked_at: granted ? null : nowIso,
        },
      });
      actions.push({ kind: 'insert_message', row: log({ ...base, linked_action: granted ? 'consent_granted' : 'consent_declined' }) });
      reply(textMessage(ev.from, granted ? 'شكراً. يمكنك الآن مشاركة موقعك الحالي من زر المرفقات ← الموقع.' : 'تم تسجيل عدم موافقتك. لن يتم استخدام أي موقع.'), granted ? 'consent_thanks' : 'consent_declined');
      return { actions, duplicate: false, unknownSender: false };
    }
    const st = id.match(/^st:([0-9a-f-]{36}):([a-z_]+)$/);
    if (st) {
      const view = ctx.views.find((v) => v.e.id === st[1]);
      const to = st[2] as OperationalStatus;
      if (!view || !(myEquipment.some((v) => v.e.id === view.e.id))) {
        actions.push({ kind: 'insert_message', row: log({ ...base, linked_action: 'rejected:not_assigned' }) });
        reply(textMessage(ev.from, 'هذه المعدة غير مسندة إليك.'), 'rejected');
        return { actions, duplicate: false, unknownSender: false };
      }
      const g = evaluateTransition(view, to, 'driver');
      actions.push({ kind: 'insert_message', row: log({ ...base, equipment_id: view.e.id, linked_action: `status:${to}` }) });
      actions.push({ kind: 'touch_driver', driver_id: driver.id, at: nowIso });
      if (!g.allowed) {
        reply(textMessage(ev.from, 'لا يمكن تحويل المعدة إلى حالة جاهزة الآن بسبب مانع سلامة/صيانة قائم. تم إبلاغ المشرف.'), 'status_blocked', view.e.id);
      } else if (g.requiresApproval) {
        actions.push({ kind: 'create_approval', row: { id: uid(), type: 'status_change', equipment_id: view.e.id, driver_id: driver.id, payload: { to, reasons: g.reasons, reported_by: 'driver_whatsapp' }, status: 'requires_supervisor_review', source: 'whatsapp', requested_by: driver.full_name } });
        reply(textMessage(ev.from, 'تم استلام ردك وإحالته لاعتماد المشرف قبل تغيير حالة المعدة.'), 'status_pending_approval', view.e.id);
      } else {
        actions.push({ kind: 'set_equipment_status', equipment_id: view.e.id, to, driver_id: driver.id, note: 'WhatsApp driver response' });
        reply(textMessage(ev.from, 'تم تحديث حالة المعدة. شكراً.'), 'status_updated', view.e.id, `await_location:${view.e.id}`);
        if (ctx.settings.notifications.whatsapp_enabled) reply(locationRequestMessage(ev.from), 'location_request', view.e.id, `await_location:${view.e.id}`);
      }
      return { actions, duplicate: false, unknownSender: false };
    }
    const pick = id.match(/^pick:([0-9a-f-]{36}):([0-9a-f-]{36})$/);
    if (pick) {
      const original = ctx.messages.find((m) => m.id === pick[1] && m.driver_id === driver.id);
      const view = myEquipment.find((v) => v.e.id === pick[2]);
      actions.push({ kind: 'insert_message', row: log({ ...base, equipment_id: view?.e.id ?? null, linked_action: 'pick_equipment' }) });
      if (original && view) actions.push({ kind: 'update_message_row', id: original.id, patch: { equipment_id: view.e.id, linked_action: `${original.linked_action ?? 'attachment'}:linked` } });
      return { actions, duplicate: false, unknownSender: false };
    }
    actions.push({ kind: 'insert_message', row: log({ ...base, linked_action: 'unrecognised_reply' }) });
    return { actions, duplicate: false, unknownSender: false };
  }

  /* --- location --- */
  if (ev.type === 'location' && ev.location) {
    const perm = consentOk(driver.id, ctx.permissions);
    if (!perm) {
      // No explicit consent on file → do not store coordinates, ask for consent first.
      actions.push({ kind: 'insert_message', row: log({ body: null, linked_action: 'rejected:no_consent' }) });
      reply(consentRequestMessage(ev.from, ctx.settings.location_retention_days), 'consent_request', undefined, 'await_consent');
      return { actions, duplicate: false, unknownSender: false };
    }
    const { view, needPick } = resolveEquipment();
    const msg = log({ body: ev.location.name ?? null, equipment_id: view?.e.id ?? null, linked_action: needPick ? 'location:await_equipment' : 'location' });
    if (needPick) {
      msg.response = JSON.stringify({ lat: ev.location.latitude, lng: ev.location.longitude });
      actions.push({ kind: 'insert_message', row: msg });
      reply(equipmentPickMessage(ev.from, msg.id, myEquipment.map((v) => ({ id: v.e.id, np: v.e.np_number, label: v.e.description }))), 'equipment_pick', undefined, `pick:${msg.id}`);
      return { actions, duplicate: false, unknownSender: false };
    }
    actions.push({ kind: 'insert_message', row: msg });
    if (!view) {
      reply(textMessage(ev.from, 'لا توجد معدة مسندة إليك في النظام. تم إبلاغ المشرف.'), 'no_equipment');
      return { actions, duplicate: false, unknownSender: false };
    }
    actions.push({
      kind: 'insert_location',
      row: {
        id: uid(),
        equipment_id: view.e.id,
        driver_id: driver.id,
        latitude: ev.location.latitude,
        longitude: ev.location.longitude,
        source: 'driver_whatsapp',
        reported_at: ev.timestamp,
        place_text: [ev.location.name, ev.location.address].filter(Boolean).join(' — ') || null,
        permission_id: perm.id,
        expires_at: new Date(ctx.now.getTime() + perm.retention_days * 86_400_000).toISOString(),
      },
    });
    actions.push({ kind: 'touch_driver', driver_id: driver.id, at: nowIso });
    reply(textMessage(ev.from, `تم تسجيل موقع المعدة ${view.e.np_number}. شكراً.`), 'location_ack', view.e.id);
    return { actions, duplicate: false, unknownSender: false };
  }

  /* --- attachments --- */
  if ((ev.type === 'image' || ev.type === 'document') && ev.media) {
    const { view, needPick } = resolveEquipment();
    const msg = log({ body: ev.media.caption ?? ev.media.filename ?? null, equipment_id: view?.e.id ?? null, linked_action: needPick ? 'attachment:await_equipment' : 'attachment' });
    actions.push({ kind: 'insert_message', row: msg });
    if (needPick) {
      reply(equipmentPickMessage(ev.from, msg.id, myEquipment.map((v) => ({ id: v.e.id, np: v.e.np_number, label: v.e.description }))), 'equipment_pick', undefined, `pick:${msg.id}`);
    } else if (view) {
      actions.push({
        kind: 'insert_document_ref',
        media_id: ev.media.id,
        row: {
          id: uid(),
          equipment_id: view.e.id,
          driver_id: driver.id,
          doc_type: ev.type === 'image' ? 'photo' : 'other',
          file_name: ev.media.filename ?? `${ev.type}-${ev.id.slice(-8)}`,
          mime_type: ev.media.mime ?? null,
          uploaded_at: ev.timestamp,
          uploaded_by: `whatsapp:${driver.full_name}`,
          storage_path: null,
        },
      });
      actions.push({ kind: 'touch_driver', driver_id: driver.id, at: nowIso });
      reply(textMessage(ev.from, 'تم استلام الملف وربطه بالمعدة. شكراً.'), 'attachment_ack', view.e.id);
    }
    return { actions, duplicate: false, unknownSender: false };
  }

  actions.push({ kind: 'insert_message', row: log({ body: null, linked_action: 'unsupported_type' }) });
  return { actions, duplicate: false, unknownSender: false };
}

export type { Equipment };

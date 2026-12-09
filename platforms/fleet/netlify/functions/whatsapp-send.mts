import { uid } from '../../src/lib/id';
import { insideServiceWindow, locationRequestMessage, statusRequestMessage, templateMessage, textMessage, normalizePhone, type WaOutboundPayload } from '../../src/lib/whatsapp';
import { buildViews } from '../../src/lib/readiness';
import { resolveSettings } from '../../src/lib/settings';
import { authenticate, adminClient, HttpError, json, loadDb, VIEW_TABLES } from '../lib/supabase';
import { graphSend } from '../lib/waSupabase';
import { textOf } from '../lib/waHandler';
import type { WhatsappMessage } from '../../src/data/types';

const KINDS = ['location_request', 'status_request', 'inspection_reminder', 'tuv_reminder', 'daily_inspection', 'presence_confirm', 'maintenance_alert', 'missing_docs'] as const;
const TEMPLATE_BY_KIND: Record<string, string> = { location_request: 'wa_location_request', status_request: 'wa_status_request', inspection_reminder: 'wa_inspection_reminder', tuv_reminder: 'wa_tuv_reminder', daily_inspection: 'wa_daily_inspection', presence_confirm: 'wa_presence_confirm', maintenance_alert: 'wa_maintenance_alert', missing_docs: 'wa_missing_docs' };

export default async (req: Request): Promise<Response> => {
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const caller = await authenticate(req, 'send_whatsapp');
    const body = (await req.json().catch(() => ({}))) as { driver_id?: string; equipment_id?: string; kind?: string };
    if (!body.driver_id || !body.equipment_id || !KINDS.includes(body.kind as (typeof KINDS)[number])) throw new HttpError(400, 'driver_id, equipment_id and a valid kind are required');

    const db = await loadDb([...VIEW_TABLES, 'notification_templates', 'whatsapp_messages']);
    const settings = resolveSettings(db.system_settings);
    if (!settings.notifications.whatsapp_enabled) throw new HttpError(409, 'WhatsApp messaging is disabled in Settings');
    const driver = db.drivers.find((d) => d.id === body.driver_id && d.active);
    if (!driver?.whatsapp_number) throw new HttpError(404, 'driver not found or has no WhatsApp number');
    const view = buildViews(db, settings, new Date()).find((v) => v.e.id === body.equipment_id);
    if (!view) throw new HttpError(404, 'equipment not found');
    const to = normalizePhone(driver.whatsapp_number);
    const free = insideServiceWindow(driver.id, db.whatsapp_messages, new Date());
    const tpl = db.notification_templates.find((t) => t.code === TEMPLATE_BY_KIND[body.kind!]);
    const date = view.tuv.expiry ?? view.inspection.next ?? view.maintenance.next ?? '';

    let payload: WaOutboundPayload;
    if (free) {
      payload =
        body.kind === 'location_request' ? locationRequestMessage(to)
        : body.kind === 'status_request' ? statusRequestMessage(to, view.e.np_number, view.e.id)
        : textMessage(to, (tpl?.body_ar ?? '').replace('{{np}}', view.e.np_number).replace('{{date}}', date));
    } else {
      // outside the 24h window only a Meta-approved template may be sent
      if (!tpl?.wa_template_name) throw new HttpError(422, 'outside the 24h window and no approved template configured');
      payload = templateMessage(to, tpl.wa_template_name, tpl.body_ar.includes('{{date}}') ? [view.e.np_number, date] : [view.e.np_number]);
    }

    const result = await graphSend(payload);
    const row: WhatsappMessage = {
      id: uid(), wa_message_id: result.id ?? null, direction: 'outbound', driver_id: driver.id, equipment_id: view.e.id, message_type: payload.type, purpose: body.kind, body: textOf(payload),
      sent_at: new Date().toISOString(), delivery_status: result.id ? 'sent' : 'failed', error: result.error ?? null,
      linked_action: body.kind === 'location_request' ? `await_location:${view.e.id}` : body.kind === 'status_request' ? `await_status:${view.e.id}` : body.kind,
      expires_at: new Date(Date.now() + settings.message_retention_days * 86_400_000).toISOString(),
    };
    const sb = adminClient();
    await sb.from('whatsapp_messages').insert({ ...row, updated_by: caller.email, update_source: 'app' });
    // success is reported only when WhatsApp returned a message id
    if (!result.id) throw new HttpError(502, result.error ?? 'WhatsApp API rejected the message');
    return json(200, { message_id: result.id, mode: free ? 'free_form' : 'template' });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    return json(status, { error: e instanceof Error ? e.message : String(e) });
  }
};

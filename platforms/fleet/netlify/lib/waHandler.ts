/**
 * WhatsApp webhook orchestration. I/O is injected (`WaRepo`) so the exact production code path is unit-tested
 * with an in-memory repository: signature check → parse → duplicate protection → identity/equipment matching →
 * consent-gated location handling → approval workflow → replies.
 */
import type { Driver, EquipmentDocument, EquipmentLocation, LocationPermission, OperationalStatus, PendingApproval, WhatsappMessage } from '../../src/data/types';
import { uid } from '../../src/lib/id';
import type { EquipmentView } from '../../src/lib/readiness';
import type { FleetSettings } from '../../src/lib/settings';
import { parseWebhook, planInbound, planStatuses, verifySignature, type InboundCtx, type WaAction, type WaOutboundPayload } from '../../src/lib/whatsapp';

export interface WaRepo {
  /** Insert; returns 'duplicate' when wa_message_id already exists (unique index). */
  insertMessage(row: WhatsappMessage): Promise<'ok' | 'duplicate'>;
  updateMessageByWaId(waId: string, patch: Partial<WhatsappMessage>): Promise<void>;
  updateMessageRow(id: string, patch: Partial<WhatsappMessage>): Promise<void>;
  setEquipmentStatus(equipmentId: string, to: OperationalStatus, driverId: string, note: string): Promise<void>;
  insertApproval(row: PendingApproval): Promise<void>;
  insertLocation(row: EquipmentLocation): Promise<void>;
  upsertPermission(row: LocationPermission): Promise<void>;
  touchDriver(driverId: string, at: string): Promise<void>;
  insertDocumentFromMedia(row: EquipmentDocument, mediaId: string): Promise<void>;
  send(payload: WaOutboundPayload): Promise<{ id?: string; error?: string }>;
  loadContext(driverPhones: string[]): Promise<Pick<InboundCtx, 'drivers' | 'views' | 'permissions' | 'messages'> & { settings: FleetSettings }>;
}

export interface WebhookOutcome {
  status: 200 | 401;
  processed: number;
  duplicates: number;
  unknownSenders: number;
  replies: number;
  errors: string[];
}

export async function handleWebhookPost(opts: { rawBody: string; signature: string | null; appSecret: string | undefined; repo: WaRepo; now: Date }): Promise<WebhookOutcome> {
  const out: WebhookOutcome = { status: 200, processed: 0, duplicates: 0, unknownSenders: 0, replies: 0, errors: [] };
  // Reject anything not signed by Meta — before parsing or touching data.
  if (!(await verifySignature(opts.rawBody, opts.signature, opts.appSecret))) return { ...out, status: 401 };

  let payload: unknown;
  try {
    payload = JSON.parse(opts.rawBody);
  } catch {
    return out; // signed but malformed: nothing to do, don't make Meta retry
  }
  const events = parseWebhook(payload);
  if (!events.length) return out;

  const ctxBase = await opts.repo.loadContext(events.filter((e) => e.kind === 'message').map((e) => (e as { from: string }).from));
  const known = new Set<string>();
  const messages = [...ctxBase.messages];
  for (const m of messages) if (m.wa_message_id) known.add(m.wa_message_id);

  for (const ev of events) {
    try {
      let actions: WaAction[];
      if (ev.kind === 'status') {
        actions = planStatuses(ev, { knownMessageIds: known });
      } else {
        const res = planInbound(ev, { now: opts.now, settings: ctxBase.settings, drivers: ctxBase.drivers, views: ctxBase.views, permissions: ctxBase.permissions, messages, knownMessageIds: known });
        if (res.duplicate) {
          out.duplicates++;
          continue;
        }
        if (res.unknownSender) out.unknownSenders++;
        actions = res.actions;
        known.add(ev.id);
      }
      let stop = false;
      for (const a of actions) {
        if (stop) break;
        switch (a.kind) {
          case 'insert_message': {
            const r = await opts.repo.insertMessage(a.row);
            if (r === 'duplicate') {
              out.duplicates++;
              stop = true; // a concurrent delivery already handled this message
            } else messages.push(a.row);
            break;
          }
          case 'update_message':
            await opts.repo.updateMessageByWaId(a.wa_message_id, a.patch);
            break;
          case 'update_message_row':
            await opts.repo.updateMessageRow(a.id, a.patch);
            break;
          case 'set_equipment_status':
            await opts.repo.setEquipmentStatus(a.equipment_id, a.to, a.driver_id, a.note);
            break;
          case 'create_approval':
            await opts.repo.insertApproval(a.row);
            break;
          case 'insert_location':
            await opts.repo.insertLocation(a.row);
            break;
          case 'upsert_permission':
            await opts.repo.upsertPermission(a.row);
            ctxBase.permissions.push(a.row);
            break;
          case 'touch_driver':
            await opts.repo.touchDriver(a.driver_id, a.at);
            break;
          case 'insert_document_ref':
            await opts.repo.insertDocumentFromMedia(a.row, a.media_id);
            break;
          case 'reply': {
            const r = await opts.repo.send(a.payload);
            const row: WhatsappMessage = {
              id: uid(), wa_message_id: r.id ?? null, direction: 'outbound', driver_id: a.driver_id ?? null, equipment_id: a.equipment_id ?? null,
              message_type: a.payload.type, purpose: a.purpose, body: textOf(a.payload), sent_at: opts.now.toISOString(),
              delivery_status: r.id ? 'sent' : 'failed', error: r.error ?? null, linked_action: a.linked_action ?? null,
              expires_at: new Date(opts.now.getTime() + ctxBase.settings.message_retention_days * 86_400_000).toISOString(),
            };
            await opts.repo.insertMessage(row);
            messages.push(row);
            if (r.id) known.add(r.id);
            out.replies++;
            break;
          }
        }
      }
      if (!stop) out.processed++;
    } catch (e) {
      out.errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  return out;
}

export function textOf(p: WaOutboundPayload): string {
  const x = p as unknown as { text?: { body?: string }; interactive?: { body?: { text?: string } }; template?: { name?: string } };
  return x.text?.body ?? x.interactive?.body?.text ?? (x.template?.name ? `[template:${x.template.name}]` : '');
}

export type { Driver, EquipmentView };

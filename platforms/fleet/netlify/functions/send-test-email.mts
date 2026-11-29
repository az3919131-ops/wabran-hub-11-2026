import { uid } from '../../src/lib/id';
import { todayInRiyadh } from '../../src/lib/dates';
import { buildTestEmail } from '../../src/lib/emailTemplates';
import { isValidEmail } from '../../src/lib/settings';
import { adminClient, authenticate, HttpError, json } from '../lib/supabase';
import { sendMail } from '../lib/mailer';

export default async (req: Request): Promise<Response> => {
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const caller = await authenticate(req, 'manage_integrations');
    const { to } = (await req.json().catch(() => ({}))) as { to?: string };
    if (!to || !isValidEmail(to)) throw new HttpError(400, 'a valid recipient e-mail is required');
    const mail = buildTestEmail(todayInRiyadh());
    const res = await sendMail({ to, ...mail });
    const now = new Date().toISOString();
    await adminClient().from('notification_logs').insert({ id: uid(), type: 'test', channel: 'email', recipient: to, dedupe_key: `test:${uid()}`, status: res.ok && res.id ? 'sent' : 'failed', provider_message_id: res.id ?? null, error: res.ok && res.id ? null : (res.error ?? 'no provider id'), attempts: 1, subject: mail.subject, sent_at: res.ok ? now : null, updated_by: caller.email, update_source: 'app' });
    if (!res.ok || !res.id) throw new HttpError(502, res.error ?? 'provider returned no message id');
    return json(200, { provider_message_id: res.id });
  } catch (e) {
    return json(e instanceof HttpError ? e.status : 500, { error: e instanceof Error ? e.message : String(e) });
  }
};

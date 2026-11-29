import { env } from '../lib/env';
import { sendMail } from '../lib/mailer';
import { retryFailed, supabaseLogStore } from '../lib/reminders';
import { adminClient, authenticate, HttpError, json, loadDb, VIEW_TABLES } from '../lib/supabase';

/** POST from the Alerts Center button: retries failed deliveries (max 5 attempts). The 30-minute schedule is retry-scheduled.mts. */
export default async (req: Request): Promise<Response> => {
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    await authenticate(req, 'manage_integrations');
    const sb = adminClient();
    const out = await retryFailed({ db: await loadDb(VIEW_TABLES), store: supabaseLogStore(sb), mailer: sendMail, now: new Date(), envAdminEmail: env('ADMIN_ALERT_EMAIL') });
    return json(200, out);
  } catch (e) {
    return json(e instanceof HttpError ? e.status : 500, { error: e instanceof Error ? e.message : String(e) });
  }
};

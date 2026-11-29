import type { Config } from '@netlify/functions';
import { env } from '../lib/env';
import { sendMail } from '../lib/mailer';
import { purgeExpired } from '../lib/retention';
import { runScheduled, supabaseLogStore } from '../lib/reminders';
import { adminClient, loadDb, VIEW_TABLES } from '../lib/supabase';

/**
 * 05:00 UTC = 08:00 Asia/Riyadh (Saudi Arabia has no DST). Reminders, daily report, weekly (Sunday) and monthly (1st) are
 * decided from the Riyadh calendar inside runScheduled(); every send is guarded by a unique dedupe key, so re-runs are safe.
 */
export default async (): Promise<Response> => {
  const sb = adminClient();
  const db = await loadDb(VIEW_TABLES);
  const out = await runScheduled({ db, store: supabaseLogStore(sb), mailer: sendMail, now: new Date(), envAdminEmail: env('ADMIN_ALERT_EMAIL') });
  const purge = await purgeExpired(sb);
  console.log('reminders-scheduled', JSON.stringify({ ...out, purge }));
  return new Response(JSON.stringify({ ...out, purge }), { status: 200 });
};

export const config: Config = { schedule: '0 5 * * *' };

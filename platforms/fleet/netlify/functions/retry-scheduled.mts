import type { Config } from '@netlify/functions';
import { env } from '../lib/env';
import { sendMail } from '../lib/mailer';
import { retryFailed, supabaseLogStore } from '../lib/reminders';
import { adminClient, loadDb, VIEW_TABLES } from '../lib/supabase';

/** Every 30 minutes: retry failed notification deliveries (max 5 attempts, content rebuilt from current data). */
export default async (): Promise<Response> => {
  const out = await retryFailed({ db: await loadDb(VIEW_TABLES), store: supabaseLogStore(adminClient()), mailer: sendMail, now: new Date(), envAdminEmail: env('ADMIN_ALERT_EMAIL') });
  console.log('retry-scheduled', JSON.stringify(out));
  return new Response(JSON.stringify(out), { status: 200 });
};

export const config: Config = { schedule: '*/30 * * * *' };

import type { Config } from '@netlify/functions';
import { adminClient } from '../lib/supabase';
import { runSharePointSync, sharepointStatus } from '../lib/spRun';

/** Every 15 minutes — only when SharePoint is configured AND enabled in Settings; otherwise a no-op. */
export default async (): Promise<Response> => {
  if (!sharepointStatus().configured) return new Response('not configured', { status: 200 });
  try {
    const r = await runSharePointSync(adminClient());
    console.log('sharepoint-sync-scheduled', r.summary);
    return new Response(r.summary, { status: 200 });
  } catch (e) {
    console.log('sharepoint-sync-scheduled skipped:', e instanceof Error ? e.message : e);
    return new Response('skipped', { status: 200 });
  }
};

export const config: Config = { schedule: '*/15 * * * *' };

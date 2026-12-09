import { adminClient, authenticate, HttpError, json } from '../lib/supabase';
import { sharepointStatus } from '../lib/spRun';

export default async (req: Request): Promise<Response> => {
  try {
    await authenticate(req, 'manage_integrations');
    const { data } = await adminClient().from('sharepoint_sync_logs').select('finished_at').eq('status', 'success').order('finished_at', { ascending: false }).limit(1);
    return json(200, { ...sharepointStatus(), last_success_at: data?.[0]?.finished_at ?? null });
  } catch (e) {
    return json(e instanceof HttpError ? e.status : 500, { error: e instanceof Error ? e.message : String(e) });
  }
};

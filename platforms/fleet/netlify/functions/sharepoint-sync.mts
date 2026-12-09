import { adminClient, authenticate, HttpError, json } from '../lib/supabase';
import { runSharePointSync } from '../lib/spRun';

/** One synchronisation pass (two-way, conflict-safe, idempotent). push / pull / retry all run the same safe pass. */
export default async (req: Request): Promise<Response> => {
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    await authenticate(req, 'manage_integrations');
    const r = await runSharePointSync(adminClient());
    return json(200, r);
  } catch (e) {
    return json(e instanceof HttpError ? e.status : 500, { error: e instanceof Error ? e.message : String(e) });
  }
};

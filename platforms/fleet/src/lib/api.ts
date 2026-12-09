import { getSupabase, supabaseConfigured } from '../data/supabaseAdapter';

export interface ApiResult<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

/**
 * Calls a Netlify Function. Functions verify the caller's Supabase JWT and role server-side;
 * secrets (WhatsApp token, Graph secret, mail API key) never reach the browser.
 */
export async function api<T = unknown>(path: string, body?: unknown, method: 'GET' | 'POST' = body === undefined ? 'GET' : 'POST'): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (supabaseConfigured) {
    const { data } = await getSupabase().auth.getSession();
    if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  try {
    const res = await fetch(`/api/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) return { ok: false, status: res.status, error: (json as { error?: string } | null)?.error ?? (text.startsWith('<') ? `HTTP ${res.status}` : text.slice(0, 200)) ?? `HTTP ${res.status}` };
    return { ok: true, status: res.status, data: json as T };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

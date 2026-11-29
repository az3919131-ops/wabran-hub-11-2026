import { env } from './env';

export interface MailAttachment {
  filename: string;
  content: Uint8Array;
  contentType: string;
}
export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: MailAttachment[];
}
export interface MailResult {
  ok: boolean;
  /** Provider-issued id. Only set when the provider really accepted the message. */
  id?: string;
  error?: string;
}
export type Mailer = (m: MailMessage) => Promise<MailResult>;

const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');

async function graphToken(): Promise<string> {
  const tenant = env('MICROSOFT_TENANT_ID');
  const res = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('MICROSOFT_CLIENT_ID')!, client_secret: env('MICROSOFT_CLIENT_SECRET')!, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (!res.ok || !j.access_token) throw new Error(`Graph token: ${j.error_description ?? res.status}`);
  return j.access_token;
}
export { graphToken };

/** Real delivery through the configured provider. Never reports success unless the provider's response says so. */
export const sendMail: Mailer = async (m) => {
  const provider = (env('EMAIL_PROVIDER') ?? (env('EMAIL_PROVIDER_API_KEY') ? 'resend' : env('MICROSOFT_CLIENT_ID') ? 'graph' : 'none')).toLowerCase();
  try {
    if (provider === 'resend') {
      const key = env('EMAIL_PROVIDER_API_KEY');
      const from = env('EMAIL_FROM');
      if (!key || !from) return { ok: false, error: 'EMAIL_PROVIDER_API_KEY / EMAIL_FROM not set' };
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [m.to], subject: m.subject, html: m.html, text: m.text, attachments: m.attachments?.map((a) => ({ filename: a.filename, content: b64(a.content) })) }),
      });
      const j = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (res.ok && j.id) return { ok: true, id: j.id };
      return { ok: false, error: `Resend ${res.status}: ${j.message ?? 'no id returned'}` };
    }
    if (provider === 'graph') {
      const sender = env('GRAPH_MAIL_SENDER');
      if (!sender || !env('MICROSOFT_CLIENT_ID')) return { ok: false, error: 'Microsoft Graph mail is not configured (GRAPH_MAIL_SENDER, MICROSOFT_*)' };
      const token = await graphToken();
      const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: { subject: m.subject, body: { contentType: 'HTML', content: m.html }, toRecipients: [{ emailAddress: { address: m.to } }], attachments: m.attachments?.map((a) => ({ '@odata.type': '#microsoft.graph.fileAttachment', name: a.filename, contentType: a.contentType, contentBytes: b64(a.content) })) },
          saveToSentItems: true,
        }),
      });
      if (res.status === 202) return { ok: true, id: res.headers.get('request-id') ?? res.headers.get('client-request-id') ?? 'graph-accepted' };
      const t = await res.text();
      return { ok: false, error: `Graph ${res.status}: ${t.slice(0, 200)}` };
    }
    return { ok: false, error: 'No e-mail provider configured (set EMAIL_PROVIDER_API_KEY + EMAIL_FROM, or Microsoft Graph variables)' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
};

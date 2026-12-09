/** Server-side environment (never exposed to the browser; none of these are VITE_ variables). */
export const env = (k: string): string | undefined => {
  const v = (globalThis as { Netlify?: { env: { get: (k: string) => string | undefined } } }).Netlify?.env.get(k) ?? process.env[k];
  return v && v.trim() ? v.trim() : undefined;
};

export const GRAPH_VERSION = () => env('WHATSAPP_GRAPH_VERSION') ?? 'v21.0';

export function healthSnapshot() {
  const provider = (env('EMAIL_PROVIDER') ?? (env('EMAIL_PROVIDER_API_KEY') ? 'resend' : env('MICROSOFT_CLIENT_ID') ? 'graph' : 'none')).toLowerCase();
  const emailConfigured = provider === 'resend' ? !!env('EMAIL_PROVIDER_API_KEY') && !!env('EMAIL_FROM') : provider === 'graph' ? !!env('MICROSOFT_TENANT_ID') && !!env('MICROSOFT_CLIENT_ID') && !!env('MICROSOFT_CLIENT_SECRET') && !!env('GRAPH_MAIL_SENDER') : false;
  return {
    supabase: !!env('SUPABASE_URL') && !!env('SUPABASE_SERVICE_ROLE_KEY'),
    whatsapp: {
      configured: !!env('WHATSAPP_ACCESS_TOKEN') && !!env('WHATSAPP_PHONE_NUMBER_ID') && !!env('WHATSAPP_VERIFY_TOKEN') && !!env('META_APP_SECRET'),
      access_token: !!env('WHATSAPP_ACCESS_TOKEN'),
      phone_number_id: !!env('WHATSAPP_PHONE_NUMBER_ID'),
      webhook_verify_token: !!env('WHATSAPP_VERIFY_TOKEN'),
      app_secret: !!env('META_APP_SECRET'),
    },
    email: { provider, configured: emailConfigured, admin_email_env: !!env('ADMIN_ALERT_EMAIL') },
    sharepoint: { configured: !!env('MICROSOFT_TENANT_ID') && !!env('MICROSOFT_CLIENT_ID') && !!env('MICROSOFT_CLIENT_SECRET') && !!env('SHAREPOINT_SITE_ID') },
  };
}

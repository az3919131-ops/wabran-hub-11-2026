# Integration Setup Guide

Project Manager Eng. Ahmed Zahran

> **Status honesty.** The WhatsApp, SharePoint and e-mail connectors are implemented and unit-tested against simulated providers
> (signature checks, duplicate handling, consent, approvals, conflict detection, retries). They have **not** been exercised against
> real Meta / Microsoft / mail accounts, because those credentials do not exist in the build environment. The app shows each
> integration as *not configured* or *configured — untested* until a real message/sync succeeds. Follow the steps below and run the
> verification in each section before relying on them.

## 1. E-mail (daily / weekly / monthly reports and reminders)
**Option A — Resend:** create an API key, verify your sending domain, set `EMAIL_PROVIDER=resend`, `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM`.
**Option B — Microsoft Graph mail:** Entra app with application permission `Mail.Send` (restrict it to one mailbox with an Exchange *Application Access Policy*), set `EMAIL_PROVIDER=graph`, `MICROSOFT_*`, `GRAPH_MAIL_SENDER`.

Behaviour you can rely on:
* Nothing is sent until `ADMIN_ALERT_EMAIL` is a valid address, was verified (test mail + confirmation) and e-mail is enabled.
* A send is marked **sent** only if the provider returns a message id; otherwise it is **failed**, retried every 30 min (max 5 attempts), and visible in *Alerts Center → Delivery log*.
* Each reminder has a dedupe key (`tuv_expiry:<equipment>:<expiry date>:<offset>` …): re-runs never resend. Offsets default to 90/60/30/15/7/1/0 days and are editable. Only the tightest threshold already reached is sent.
* Schedules use Asia/Riyadh: daily 08:00, weekly Sunday, monthly on the 1st (with an Excel attachment).
**Verify:** Alerts Center → *Send test e-mail*; then check the delivery log shows a provider id.

## 2. WhatsApp Business Cloud API
1. Meta for Developers → create a *Business* app → add the **WhatsApp** product → note the **Phone number ID**, create a permanent **system-user access token** (`whatsapp_business_messaging`, `whatsapp_business_management`).
2. Netlify env: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN` (random string), `META_APP_SECRET` (App settings → Basic).
3. Meta → WhatsApp → Configuration → Webhook: callback URL `https://<your-site>/api/whatsapp-webhook`, the verify token above, subscribe to **messages**.
4. Register message templates in WhatsApp Manager using the names listed in *WhatsApp Updates → Setup* (`fleet_status_request`, `fleet_location_request`, …). Business-initiated messages outside the 24-hour window must use an approved template; inside the window the app sends interactive messages.
5. Add drivers with their WhatsApp numbers (international format). Enable WhatsApp in *Alerts Center → Preferences*.

What the code guarantees (all covered by tests): the raw body signature (`X-Hub-Signature-256`, HMAC-SHA256 with the app secret) is checked first and an unconfigured secret fails closed; duplicate deliveries are ignored (unique `wa_message_id`); senders are matched to drivers by phone number, unknown senders are recorded without content and ignored; a driver with several machines is asked which one; **a shared location is stored only if the driver gave explicit consent** (consent request with purpose / retention / visibility is sent first; the word «إيقاف» withdraws it); a status change that would put an expired-TUV machine back to work (or conflicts with a Safety Hold) is routed to supervisor approval and never applied from the driver's reply alone.

Platform limits: the Cloud API delivers a shared location as a single message — it does **not** stream live location. For continuous positions use the optional driver web check-in (consent-gated, one point per tap) or a GPS device/approved fleet API.
**Verify:** send "Status request" from an equipment page to your own number, answer from your phone, and confirm the status/location appear and the message history shows the delivery + response.

## 3. SharePoint Online (Microsoft Graph)
1. Entra ID → App registrations → new app → **Application** permission `Sites.Selected` (grant admin consent). Create a client secret.
2. Grant the app access to **one** site only (least privilege), e.g. with Graph: `POST /sites/{site-id}/permissions` `{ "roles": ["write"], "grantedToIdentities": [{ "application": { "id": "<client id>", "displayName": "Fleet" } }] }`.
3. Create the 7 document libraries on the site: TUV Certificates, Inspection Reports, Maintenance Reports, Equipment Documents, Driver Documents, Photos, Archived Reports. The 10 lists are created automatically on first sync.
4. Netlify env: `MICROSOFT_TENANT_ID`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `SHAREPOINT_SITE_ID`. Then *Settings → SharePoint sync → Enabled*.

Sync design: Supabase is the system of record. Each list item carries `AppId` (stable UUID → no duplicates), `AppVersion`, `AppHash` and `AppSource`. If a row changed in the app **and** its item was edited in SharePoint since the last sync, a **conflict** is logged with both versions and *neither side is overwritten*. SharePoint edits of whitelisted columns (e.g. description, notes) are pulled into the app (source = `sharepoint`), guarded by the row version. Items typed by hand are linked to existing rows by NP number instead of creating duplicates. Location coordinates are never exported. Failed writes are logged and retried by the next pass (idempotent).
**Verify:** *SharePoint Center → Push*, open the list in SharePoint, edit a note, run again and confirm it appears in the app; edit the same field on both sides to see the conflict log.

## 4. TÜV AUSTRIA
There is **no** integration: no official verification API is available/authorised. Every certificate is *Not independently verified* until an authorised reviewer records a verification result with a reference (*TUV page → Verify*). Expiry dates from Excel are treated as recorded data only.

## 5. GPS / third-party fleet tracking (future)
`equipment_locations.source` already supports `gps_device` and `fleet_api`. Add a function that authenticates the device/vendor webhook and inserts rows; the map, freshness rules and retention apply unchanged. Do this only after the privacy review (purpose, scope, retention, access) in the PDPL section of the README.

## 6. ERP / Odoo / Power BI / project systems (future)
The schema is plain PostgreSQL with UUID keys and `update_source`/`version` columns: Power BI can connect read-only to a Supabase replica/view; Odoo/ERP sync can follow the same pattern as `netlify/lib/sharepoint.ts` (stable id + version + conflict log).

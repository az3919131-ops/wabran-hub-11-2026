# Deployment Guide — SMART FLEET & EQUIPMENT CONTROL CENTER

Project Manager Eng. Ahmed Zahran

## Sign-in (hub accounts)

Without Supabase the only way in is a Wabran hub account; the hub functions check the password and every read and write of shared data. There is no passwordless link, training login or built-in password.

Set these on the **hub** site (`wabran-najran-hub` → Environment variables), then redeploy it:

| Variable | Use |
|---|---|
| `OWNER_EMAILS` | The owner's addresses, comma-separated. The first is the main one: the owner's reset link is always mailed there. The others also work as sign-in names for the same account. |
| `RESEND_API_KEY` | Mail provider key. Without it "forgot password" answers that mail is not set up. |
| `MAIL_FROM` | Sender on a domain verified in Resend. Without it Resend's test sender is used, which only delivers to the Resend account's own address. |

## 0. What you get at each stage

| Stage | What works | Shared across devices? |
|---|---|---|
| **A. Deploy only (no env vars)** | The whole UI in *local mode*: data lives in the browser's IndexedDB, seeded with the 17 rows from `TUV AUSTRIA.xlsx`. Sign-in is the Wabran hub account (see above). | ❌ No — each browser has its own copy |
| **B. + Supabase** (steps 1–4) | Persistent shared PostgreSQL, real login, Row Level Security, file storage, realtime. | ✅ |
| **C. + Netlify Functions secrets** | Scheduled e-mail reminders/reports, test e-mail, retry queue, WhatsApp webhook/sending, SharePoint sync. | ✅ |

Stage B is required before anyone relies on the data. Stage C features are individually optional.

## 1. Supabase project
1. Create a project at supabase.com (choose a region close to Saudi Arabia; keep the project private).
2. **Authentication → Providers → Email**: turn **off** "Allow new users to sign up" (accounts are created by the administrator).
3. SQL editor — run, in order, the files in `supabase/`:
   1. `migrations/0001_schema.sql`
   2. `migrations/0002_rls.sql`
   3. `migrations/0003_storage_realtime.sql`
   4. `seed.sql` (the 17 equipment rows + templates + default settings; idempotent)
   
   (CLI alternative: `supabase link` then `supabase db push`.)
4. **Authentication → Users → Add user** — create the first administrator **before** sharing the URL. The first profile created becomes `admin`; every later user starts as `viewer` until an admin promotes them in *Users & Roles*.
5. **Project settings → API**: copy the URL, the publishable (anon) key and the service-role key.

## 2. Netlify site
1. *Add new site → Import from Git* → this repository.
2. **Base directory:** `platforms/fleet` · **Build command:** `npm run build` · **Publish directory:** `dist` · **Functions directory:** `netlify/functions` (all pre-set in `platforms/fleet/netlify.toml`).
3. *Site settings → Environment variables* — add (see `.env.example`):
   * Frontend: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
   * Server: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, plus the integration variables you need.
   * Never put a secret in a `VITE_` variable — those are compiled into the public bundle.
4. Deploy. SPA redirects are configured, so deep links such as `/equipment/<id>` work after refresh.
5. Scheduled functions (declared in code, active on production deploys): `reminders-scheduled` 05:00 UTC (= 08:00 Riyadh), `retry-scheduled` every 30 min, `sharepoint-sync-scheduled` every 15 min (no-op until configured and enabled).

## 3. First-run checklist
- [ ] Log in as the admin → *Settings* → enter `ADMIN_ALERT_EMAIL` → **Send verification e-mail** → **Confirm** → enable e-mail in *Alerts Center → Preferences*.
- [ ] *Alerts Center → Send test e-mail* returns a provider message id (a failure shows the provider's error).
- [ ] *Drivers*: add drivers with WhatsApp numbers in international format (`9665xxxxxxxx`).
- [ ] Optional: *Import Center* → re-import `TUV AUSTRIA.xlsx` (all 17 rows should show "Unchanged").

## 4. Local development
```bash
cd platforms/fleet
npm install
npm run dev            # http://localhost:5173 — local mode unless VITE_SUPABASE_* are set
npm test               # 105 unit/integration tests (incl. real PostgreSQL via PGlite for RLS)
npm run build && npm run preview
npm run test:e2e       # Playwright checks against the preview server (port 4173)
npm run test:responsive
npm run test:signin    # sign-in, forgot password and refusal of passwordless entry
npm run seed:build     # regenerate seed.sql + local seed from data/TUV AUSTRIA.xlsx
```

## 5. Security notes
* RLS is enforced in the database; the UI only mirrors it. Service-role key exists only in Netlify function env.
* Documents live in the private `fleet-documents` bucket; the browser receives 5-minute signed URLs.
* Location data is deleted automatically after the retention period (default 90 days) by the daily job; coordinates are never copied into the audit log or SharePoint.
* Keep Supabase backups/PITR enabled according to company policy.

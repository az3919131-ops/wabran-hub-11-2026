# SMART FLEET & EQUIPMENT CONTROL CENTER

مركز التحكم بالمعدات ووسائل النقل — مشروعات الشركة السعودية للكهرباء، منطقة نجران.
React + TypeScript + Vite + Tailwind · Supabase (PostgreSQL / Auth / Storage) · Netlify (hosting, Functions, scheduled functions).

Project Manager Eng. Ahmed Zahran

**Live (local mode, no shared DB yet):** https://smart-fleet-najran.netlify.app — Netlify site `smart-fleet-najran`, deployed from this folder.

See also: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) · [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md) · [`.env.example`](.env.example)

---

## What is real, and what still needs your accounts

| Area | State | Evidence |
|---|---|---|
| Excel analysis of `TUV AUSTRIA.xlsx` (17 rows; NP kept as text, `0880`/`0887` keep their zeros; SL# `02` duplicated and flagged) | ✅ done & tested | `tests/tuv-import.test.ts`, E2E re-import = 17 unchanged |
| Dynamic TUV status — 14 future / 1 expired (`1339`, 23‑03‑2025) / 2 incomplete (`1251` NO RECORD, `1118` "-") at 29‑Nov‑2026, recomputed from today's Riyadh date | ✅ | unit tests + browser KPIs |
| Expiry status ≠ certificate verification ≠ inspection ≠ maintenance ≠ availability (five separate dimensions) | ✅ | dashboard "five dimensions" card, `src/lib/readiness.ts` |
| Readiness rules engine (expired TUV block, Safety Hold, maintenance, verification required) incl. DB-level safety-hold trigger | ✅ | `tests/readiness.test.ts`, `tests/db.test.ts`, E2E |
| 22+ pages: dashboard, register, 360° profile, TUV center, inspections (+daily form, calendar), maintenance, drivers/operators + consent, map, assignments (+conflicts), daily status, WhatsApp, import wizard, SharePoint, alerts, 18 reports, audit, users, settings | ✅ built, smoke-tested in Chromium (0 console errors) | `scripts/smoke.cjs`, `scripts/e2e.cjs` |
| Database: 23 required tables (+5), UUID keys, FKs, indexes, versioning, audit triggers, **RLS**, private storage bucket | ✅ executed on real PostgreSQL (PGlite) with the same migrations | `tests/db.test.ts` (22 tests) |
| Responsive 1440 / 768 / 390 / 320 | ✅ no horizontal page scroll on 18 routes | `scripts/responsive-check.cjs` |
| **Shared persistent database** | ⚠️ **needs your Supabase project** (migrations ready). Without `VITE_SUPABASE_*` the app runs in clearly-labelled *local mode* (this browser only). | `docs/DEPLOYMENT.md` |
| E-mail reminders / reports | ⚠️ implemented + tested with a simulated provider (dedupe, failure handling, retry, Saudi calendar). Needs a mail provider key and a verified `ADMIN_ALERT_EMAIL`. Never reports success without a provider message id. | `tests/server.test.ts` |
| WhatsApp Business Cloud API | ⚠️ implemented + tested with a simulated Meta payload (signature, duplicates, identity, consent, approvals). **Not yet exercised with a real number.** | `tests/server.test.ts`, `docs/INTEGRATIONS.md` |
| SharePoint two‑way sync | ⚠️ sync engine (stable ids, versions, conflict detection, retries, attachments) tested with fakes; Graph binding **not yet run against a tenant**. | `tests/server.test.ts` |
| TÜV AUSTRIA verification | ⛔ no official API → every certificate is "Not independently verified" until a reviewer records a result | — |
| Live GPS tracking | ⛔ not claimed. Locations are *last reported* (WhatsApp one‑off message, driver web check‑in, manual) with time + source + freshness. GPS/fleet‑API columns are ready. | — |

## Architecture

```
src/lib/*            pure domain logic, shared by browser and Netlify Functions (dates/Riyadh, tuv, readiness, importer, alerts, whatsapp, reports…)
src/data/*           types, adapters: SupabaseAdapter (shared) | LocalAdapter (IndexedDB, local mode), generated seed
src/store/*          app state (auth, data, mutations, status guard, approvals), shared filter state (cross-filtering)
src/pages/*          one file per sidebar page
netlify/functions/*  whatsapp-webhook, whatsapp-send, reminders-scheduled, retry-scheduled, notifications-retry, send-test-email,
                     sharepoint-status/-sync/-sync-scheduled, health
netlify/lib/*        supabase admin + JWT/role auth, mailer (Resend | Graph), reminder engine, WhatsApp handler, SharePoint engine
supabase/migrations  0001 schema · 0002 RLS · 0003 storage + realtime      supabase/seed.sql  (generated from the Excel)
```

Key rules implemented: NP# is the identifier (TEXT) — SL# never is · original text, source file/row, import date, parsed date and data‑quality status kept for every imported row · nothing is deleted by an import (previous certificates stay as history) · no invented locations or numbers · stale locations are labelled *Stale*, never live · a valid‑looking date never makes equipment "ready" · server secrets only in Netlify function env.

### Roles (enforced by RLS, mirrored in the UI)
Admin · Logistics Manager · Fleet Supervisor · Maintenance Engineer · HSE Inspector · Driver (own equipment only) · Viewer (reports; no locations/driver contacts). Matrix: *Users & Roles* page.

### Privacy / PDPL notes (design measures — have legal review the policy text)
* Purpose limitation: locations are used only to update the position of the assigned equipment.
* **Explicit prior consent** per driver (purpose, retention, who can see it) before any driver‑attributed location is accepted — enforced in the WhatsApp flow *and* by an RLS policy; consent can be withdrawn at any time (driver page, or the word «إيقاف» on WhatsApp); withdrawal is honoured immediately.
* No covert or continuous tracking; the driver web check‑in sends one point per tap; WhatsApp sends one message per share.
* Not sharing a location is not treated as a violation — reports show it neutrally ("per company policy").
* Retention: location points and WhatsApp message content expire (defaults 90 / 180 days, editable) and are purged by the daily job.
* Audit log is append‑only; coordinates are never copied into it or into SharePoint.
* Access to locations is limited to Admin / Logistics Manager / Fleet Supervisor; documents are in a private bucket with short‑lived signed URLs; all traffic is HTTPS (HSTS header set).

## Commands
```bash
npm install
npm run dev | build | preview
npm test                 # 105 tests (domain, import, readiness, WhatsApp, e-mail, SharePoint, PostgreSQL RLS)
npm run test:e2e         # real Chromium against `vite preview` on :4173
npm run test:responsive  # 4 viewport widths × 18 routes
npm run seed:build       # regenerate seed from data/TUV AUSTRIA.xlsx
```

## Known limitations / next steps
* "PDF" export = print‑ready HTML → *Save as PDF* (correct Arabic shaping; no server‑side PDF yet). Monthly e‑mail report is an Excel attachment.
* Imports accept XLSX/XLS/CSV. PDFs/images can be attached to equipment but are not parsed (no approved extraction method).
* The default map uses OpenStreetMap tiles (fine for evaluation). For production traffic use a licensed provider — set `VITE_MAPBOX_TOKEN`.
* SharePoint pull is limited to whitelisted columns (description, notes, driver names…); everything else is push‑only by design.
* The SheetJS build comes from the `@e965/xlsx` mirror of SheetJS 0.20.x (the npm `xlsx` package is stuck on a vulnerable 0.18.5).

-- SMART FLEET & EQUIPMENT CONTROL CENTER — schema
-- PostgreSQL / Supabase. UUID primary keys, NP number kept as TEXT (leading zeros preserved),
-- DATE for business dates, TIMESTAMPTZ for events, foreign keys + indexes, optimistic versioning.

create extension if not exists pgcrypto;
create schema if not exists app;

-- Columns shared by every business table (copied with LIKE ... INCLUDING DEFAULTS).
create table app.base_columns (
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            integer     not null default 1,
  updated_by         text,
  update_source      text,
  sharepoint_item_id text
);

-- Row versioning: a writer must present the version it read. A stale write fails with a
-- serialization error instead of silently overwriting a newer update (also used by the SharePoint sync).
create or replace function app.touch_row() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.version is distinct from old.version then
      raise exception 'version_conflict: % row % was changed by someone else (have %, sent %)', tg_table_name, old.id, old.version, new.version
        using errcode = '40001';
    end if;
    new.version := old.version + 1;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------- reference data
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  customer text,
  region text,
  active boolean not null default true,
  like app.base_columns including defaults
);

create table public.sites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete set null,
  name text not null,
  region text,
  center_lat double precision check (center_lat between -90 and 90),
  center_lng double precision check (center_lng between -180 and 180),
  active boolean not null default true,
  like app.base_columns including defaults
);
create index sites_project_idx on public.sites(project_id);

create table public.equipment_types (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name_en text not null,
  name_ar text not null,
  daily_checklist jsonb,
  like app.base_columns including defaults
);

-- ---------------------------------------------------------------- people
create table public.drivers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  employee_number text,
  mobile_number text,
  whatsapp_number text,
  license_type text,
  license_expiry date,
  project_id uuid references public.projects(id) on delete set null,
  site_id uuid references public.sites(id) on delete set null,
  duty_status text not null default 'off_duty' check (duty_status in ('on_duty','off_duty','driving','at_site','on_break','unavailable','awaiting_response')),
  last_checkin_at timestamptz,
  active boolean not null default true,
  like app.base_columns including defaults
);
create unique index drivers_employee_uq on public.drivers(employee_number) where employee_number is not null;
create index drivers_whatsapp_idx on public.drivers(whatsapp_number);

create table public.operators (like public.drivers including all);
-- LIKE ... INCLUDING ALL copies defaults/constraints/indexes but the primary key default needs a fresh sequence-free uuid default (kept).

-- ---------------------------------------------------------------- equipment
create table public.equipment (
  id uuid primary key default gen_random_uuid(),
  np_number text not null unique,                       -- operational identifier, TEXT: '0880' keeps its zero
  sl_number text,                                       -- NOT unique in the source files
  description text not null,                            -- original description text
  equipment_type_id uuid references public.equipment_types(id) on delete set null,
  equipment_type text not null default 'Unclassified',
  manufacturer text,
  model text,
  plate_number text,
  serial_number text,
  chassis_number text,
  asset_number text,
  project_id uuid references public.projects(id) on delete set null,
  department text,
  contractor text,
  site_id uuid references public.sites(id) on delete set null,
  assigned_driver_id uuid references public.drivers(id) on delete set null,
  assigned_operator_id uuid references public.operators(id) on delete set null,
  operational_status text not null default 'unknown' check (operational_status in ('available','working','standby','under_maintenance','under_inspection','out_of_service','awaiting_tuv','awaiting_documents','unavailable','unknown')),
  operational_status_at timestamptz,
  last_activity_at timestamptz,
  odometer numeric,
  engine_hours numeric,
  notes text,
  source_file text,
  source_row integer,
  import_date timestamptz,
  import_batch_id uuid,
  source_raw jsonb,
  quality_notes jsonb,
  active boolean not null default true,
  like app.base_columns including defaults
);
create index equipment_type_idx on public.equipment(equipment_type_id);
create index equipment_project_idx on public.equipment(project_id);
create index equipment_driver_idx on public.equipment(assigned_driver_id);
create index equipment_status_idx on public.equipment(operational_status);

create table public.tuv_certificates (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  certificate_number text,
  inspection_agency text,
  inspection_date date,
  parsed_expiry_date date,
  original_expiry_text text,
  data_quality_status text not null check (data_quality_status in ('valid_date','no_record','missing_date','unparseable_date')),
  -- Certificate Verification Status is deliberately separate from the expiry date.
  verification_status text not null default 'not_independently_verified' check (verification_status in ('not_independently_verified','verification_required','verified_by_reviewer','verification_failed')),
  verification_ref text,
  verified_by text,
  verified_at timestamptz,
  inspection_result text check (inspection_result in ('pass','fail','conditional')),
  next_inspection_date date,
  document_id uuid,
  source_file text,
  source_row integer,
  import_date timestamptz,
  import_batch_id uuid,
  is_current boolean not null default true,
  like app.base_columns including defaults
);
create index tuv_equipment_idx on public.tuv_certificates(equipment_id);
create index tuv_expiry_idx on public.tuv_certificates(parsed_expiry_date);
create unique index tuv_one_current_per_equipment on public.tuv_certificates(equipment_id) where is_current;

create table public.equipment_assignments (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  operator_id uuid references public.operators(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  site_id uuid references public.sites(id) on delete set null,
  start_date date not null,
  end_date date,
  status text not null default 'planned' check (status in ('planned','active','completed','cancelled')),
  supervisor text,
  notes text,
  like app.base_columns including defaults,
  check (end_date is null or end_date >= start_date)
);
create index assignments_equipment_idx on public.equipment_assignments(equipment_id, start_date);

create table public.inspections (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  kind text not null check (kind in ('periodic','daily','safety','tuv')),
  inspection_date date not null,
  next_due_date date,
  result text not null default 'pending' check (result in ('pass','fail','conditional','pending')),
  inspector text,
  checklist jsonb,
  notes text,
  safety_critical boolean not null default false,
  like app.base_columns including defaults
);
create index inspections_equipment_idx on public.inspections(equipment_id, inspection_date desc);

create table public.maintenance_records (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  maintenance_type text not null check (maintenance_type in ('preventive','corrective','periodic_service','repair','other')),
  status text not null default 'scheduled' check (status in ('scheduled','in_progress','completed','overdue','cancelled')),
  last_date date,
  next_date date,
  odometer numeric,
  engine_hours numeric,
  notes text,
  like app.base_columns including defaults
);
create index maintenance_equipment_idx on public.maintenance_records(equipment_id, next_date);

create table public.safety_issues (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  severity text not null check (severity in ('critical','major','minor')),
  status text not null default 'open' check (status in ('open','closed')),
  description text not null,
  reported_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by text,
  closure_note text,
  like app.base_columns including defaults,
  check ((status = 'closed') = (closed_at is not null))
);
create index safety_open_idx on public.safety_issues(equipment_id) where status = 'open';

create table public.equipment_status_history (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  from_status text,
  to_status text not null,
  changed_at timestamptz not null default now(),
  changed_by text,
  source text not null,
  reason text,
  approval_id uuid,
  like app.base_columns including defaults
);
create index status_history_idx on public.equipment_status_history(equipment_id, changed_at desc);

-- ---------------------------------------------------------------- locations (privacy sensitive)
create table public.location_permissions (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  granted boolean not null,
  purpose text not null,
  scope text not null check (scope in ('single_report','during_shift','until_revoked')),
  channel text not null check (channel in ('whatsapp','web','paper','other')),
  policy_version text not null,
  retention_days integer not null check (retention_days between 1 and 3650),
  visible_to jsonb not null default '[]'::jsonb,
  granted_at timestamptz,
  revoked_at timestamptz,
  like app.base_columns including defaults
);
create index location_permissions_driver_idx on public.location_permissions(driver_id, created_at desc);

create table public.equipment_locations (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision,
  source text not null check (source in ('driver_whatsapp','driver_web_checkin','manual','gps_device','fleet_api')),
  reported_at timestamptz not null default now(),
  place_text text,
  permission_id uuid references public.location_permissions(id) on delete set null,
  expires_at timestamptz,
  like app.base_columns including defaults
);
create index locations_equipment_idx on public.equipment_locations(equipment_id, reported_at desc);
create index locations_expiry_idx on public.equipment_locations(expires_at);

create table public.driver_checkins (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  equipment_id uuid references public.equipment(id) on delete set null,
  checkin_at timestamptz not null default now(),
  duty_status text,
  source text not null,
  note text,
  like app.base_columns including defaults
);
create index checkins_driver_idx on public.driver_checkins(driver_id, checkin_at desc);

-- ---------------------------------------------------------------- messaging
create table public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  wa_message_id text,
  direction text not null check (direction in ('outbound','inbound')),
  driver_id uuid references public.drivers(id) on delete set null,
  equipment_id uuid references public.equipment(id) on delete set null,
  message_type text not null,
  purpose text,
  body text,
  sent_at timestamptz not null default now(),
  delivery_status text not null default 'queued' check (delivery_status in ('queued','sent','delivered','read','failed','received')),
  response text,
  response_at timestamptz,
  linked_action text,
  error text,
  expires_at timestamptz,
  like app.base_columns including defaults
);
create unique index whatsapp_wa_id_uq on public.whatsapp_messages(wa_message_id) where wa_message_id is not null; -- duplicate webhook protection
create index whatsapp_driver_idx on public.whatsapp_messages(driver_id, sent_at desc);
create index whatsapp_expiry_idx on public.whatsapp_messages(expires_at);

create table public.notification_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  channel text not null check (channel in ('email','whatsapp','in_app')),
  name text not null,
  subject_ar text,
  subject_en text,
  body_ar text not null default '',
  body_en text,
  wa_template_name text,
  active boolean not null default true,
  like app.base_columns including defaults
);

create table public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  channel text not null check (channel in ('email','whatsapp','in_app')),
  recipient text not null,
  dedupe_key text not null unique,                     -- same reminder can never be sent twice
  status text not null check (status in ('queued','sent','failed','skipped')),
  provider_message_id text,
  error text,
  attempts integer not null default 0,
  equipment_id uuid references public.equipment(id) on delete set null,
  subject text,
  sent_at timestamptz,
  next_retry_at timestamptz,
  like app.base_columns including defaults
);
create index notification_logs_status_idx on public.notification_logs(status, next_retry_at);

create table public.sharepoint_sync_logs (
  id uuid primary key default gen_random_uuid(),
  list_name text not null,
  direction text not null check (direction in ('push','pull')),
  record_id text,
  status text not null check (status in ('success','failed','conflict','skipped','not_configured')),
  error text,
  attempts integer not null default 1,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  conflict jsonb,
  like app.base_columns including defaults
);
create index sp_sync_status_idx on public.sharepoint_sync_logs(status, started_at desc);

-- ---------------------------------------------------------------- documents / imports / audit
create table public.equipment_documents (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid references public.equipment(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  doc_type text not null check (doc_type in ('tuv_certificate','registration','insurance','periodic_inspection','driver_license','operator_license','maintenance_report','safety_report','photo','other')),
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  storage_path text,
  data_url text,
  uploaded_by text,
  uploaded_at timestamptz not null default now(),
  expiry_date date,
  verification_result text,
  verification_ref text,
  archived boolean not null default false,
  sharepoint_url text,
  like app.base_columns including defaults
);
create index documents_equipment_idx on public.equipment_documents(equipment_id, doc_type);

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  mode text not null,
  sheet_name text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  user_label text,
  total_rows integer not null default 0,
  added integer not null default 0,
  updated integer not null default 0,
  skipped integer not null default 0,
  errors jsonb not null default '[]'::jsonb,
  summary jsonb,
  like app.base_columns including defaults
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  user_label text,
  action text not null,
  entity text not null,
  entity_id text,
  detail jsonb,
  source text,
  like app.base_columns including defaults
);
create index audit_at_idx on public.audit_logs(at desc);
create index audit_entity_idx on public.audit_logs(entity, entity_id);

-- ---------------------------------------------------------------- users & settings
create table public.users_profiles (
  id uuid primary key,                                 -- = auth.users.id
  full_name text not null,
  email text not null,
  role text not null default 'viewer' check (role in ('admin','logistics_manager','fleet_supervisor','maintenance_engineer','hse_inspector','driver','viewer')),
  driver_id uuid references public.drivers(id) on delete set null,
  active boolean not null default true,
  like app.base_columns including defaults
);

create table public.system_settings (
  id text primary key,                                 -- setting key
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text,
  version integer not null default 1
);

create table public.daily_equipment_status (
  id uuid primary key default gen_random_uuid(),
  status_date date not null,
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  site_id uuid references public.sites(id) on delete set null,
  current_status text not null check (current_status in ('available','working','standby','under_maintenance','under_inspection','out_of_service','awaiting_tuv','awaiting_documents','unavailable','unknown')),
  working_hours numeric check (working_hours is null or (working_hours >= 0 and working_hours <= 24)),
  engine_hours numeric,
  inspection_status text,
  maintenance_status text,
  location_text text,
  stop_reason text,
  required_action text,
  remarks text,
  attachment_id uuid,
  source text not null check (source in ('manual','excel','whatsapp','sharepoint','gps')),
  like app.base_columns including defaults,
  unique (status_date, equipment_id)
);

create table public.pending_approvals (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('status_change','ready_override','location_update','document','other')),
  equipment_id uuid references public.equipment(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  requested_by text,
  payload jsonb not null default '{}'::jsonb,
  status text not null check (status in ('pending_driver_response','driver_confirmed','driver_rejected','requires_supervisor_review','approved','completed','rejected')),
  decided_by text,
  decided_at timestamptz,
  decision_note text,
  source text not null default 'manual',
  like app.base_columns including defaults
);
create index approvals_status_idx on public.pending_approvals(status);

create table public.saved_filters (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  name text not null,
  filter jsonb not null,
  owner text,
  like app.base_columns including defaults
);

create table public.inspection_templates (
  id uuid primary key default gen_random_uuid(),
  equipment_type_id uuid references public.equipment_types(id) on delete cascade,
  equipment_type_name text,
  name text not null,
  items jsonb not null default '[]'::jsonb,
  like app.base_columns including defaults
);

-- ---------------------------------------------------------------- versioning triggers on every business table
do $$
declare t text;
begin
  for t in select unnest(array[
    'projects','sites','equipment_types','drivers','operators','equipment','tuv_certificates','equipment_assignments','inspections',
    'maintenance_records','safety_issues','equipment_status_history','location_permissions','equipment_locations','driver_checkins',
    'whatsapp_messages','notification_templates','notification_logs','sharepoint_sync_logs','equipment_documents','import_batches',
    'users_profiles','system_settings','daily_equipment_status','pending_approvals','saved_filters','inspection_templates'])
  loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function app.touch_row()', t || '_touch', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- audit trail (DB level, tamper-resistant)
create or replace function app.audit_row() returns trigger language plpgsql security definer set search_path = public, app as $$
declare
  rec jsonb;
  who text;
begin
  begin who := coalesce((select email from public.users_profiles where id = auth.uid()), auth.uid()::text, current_user); exception when others then who := current_user; end;
  if tg_op = 'DELETE' then rec := to_jsonb(old); else rec := to_jsonb(new); end if;
  insert into public.audit_logs(user_label, action, entity, entity_id, detail, source)
  values (who, tg_op, tg_table_name, rec->>'id',
    case
      when tg_table_name = 'equipment_locations' then jsonb_build_object('source', rec->>'source', 'equipment_id', rec->>'equipment_id') -- never copy coordinates into the log
      when tg_op = 'UPDATE' then jsonb_build_object('before', to_jsonb(old) - 'source_raw', 'after', rec - 'source_raw')
      else rec - 'source_raw'
    end, 'db');
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  for t in select unnest(array['equipment','tuv_certificates','equipment_assignments','equipment_locations','location_permissions','drivers','operators','users_profiles','system_settings','pending_approvals','safety_issues','maintenance_records'])
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_row()', t || '_audit', t);
  end loop;
end $$;

-- Equipment status changes are recorded automatically so the history cannot be skipped by a client.
create or replace function app.log_status_change() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if new.operational_status is distinct from old.operational_status then
    insert into public.equipment_status_history(equipment_id, from_status, to_status, changed_by, source, reason)
    values (new.id, old.operational_status, new.operational_status, coalesce(new.updated_by, current_user), coalesce(new.update_source, 'manual'), null);
    new.operational_status_at := now();
  end if;
  return new;
end $$;
create trigger equipment_status_log before update on public.equipment for each row execute function app.log_status_change();

-- Safety hold: equipment with an open CRITICAL safety issue can never be moved into an operable state.
create or replace function app.enforce_safety_hold() returns trigger language plpgsql as $$
begin
  if new.operational_status in ('available','working','standby')
     and new.operational_status is distinct from old.operational_status
     and exists (select 1 from public.safety_issues s where s.equipment_id = new.id and s.status = 'open' and s.severity = 'critical') then
    raise exception 'safety_hold: equipment % has an open critical safety issue', new.np_number using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger equipment_safety_hold before update on public.equipment for each row execute function app.enforce_safety_hold();

-- Data retention: remove expired location points and expired WhatsApp message content.
create or replace function app.purge_expired() returns jsonb language plpgsql security definer set search_path = public as $$
declare l integer; m integer;
begin
  delete from public.equipment_locations where expires_at is not null and expires_at < now(); get diagnostics l = row_count;
  update public.whatsapp_messages set body = null, response = null where expires_at is not null and expires_at < now() and (body is not null or response is not null); get diagnostics m = row_count;
  return jsonb_build_object('locations_deleted', l, 'messages_scrubbed', m);
end $$;

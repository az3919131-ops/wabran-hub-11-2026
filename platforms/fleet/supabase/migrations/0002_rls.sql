-- Row Level Security. Role comes from public.users_profiles (never from client-supplied claims).
-- Service-role keys (Netlify Functions) bypass RLS by design and are never exposed to the browser.

create or replace function app.current_role() returns text language sql stable security definer set search_path = public as $$
  select role from public.users_profiles where id = auth.uid() and active
$$;

create or replace function app.current_driver() returns uuid language sql stable security definer set search_path = public as $$
  select driver_id from public.users_profiles where id = auth.uid() and active
$$;

create or replace function app.is_role(variadic roles text[]) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(app.current_role() = any(roles), false)
$$;

grant usage on schema app to authenticated, anon;
grant execute on function app.current_role(), app.current_driver(), app.is_role(text[]) to authenticated, anon;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Table privileges: nothing for anon; authenticated rows are filtered by the policies below.
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
-- audit log is append-only for everyone except the owner.
revoke update, delete on public.audit_logs from authenticated;

-- ---- helper: who can read operational fleet data
-- 'fleet readers' = every role except driver. Drivers only see their own equipment/rows.
do $$
declare t text;
begin
  for t in select unnest(array['projects','sites','equipment_types','tuv_certificates','equipment_assignments','inspections','maintenance_records','safety_issues','equipment_status_history','daily_equipment_status','inspection_templates','notification_templates'])
  loop
    execute format($f$create policy %1$s_read on public.%1$I for select to authenticated using (app.is_role('admin','logistics_manager','fleet_supervisor','maintenance_engineer','hse_inspector','viewer'))$f$, t);
  end loop;
end $$;

-- Writes
create policy projects_write on public.projects for all to authenticated using (app.is_role('admin','logistics_manager')) with check (app.is_role('admin','logistics_manager'));
create policy sites_write on public.sites for all to authenticated using (app.is_role('admin','logistics_manager')) with check (app.is_role('admin','logistics_manager'));
create policy equipment_types_write on public.equipment_types for all to authenticated using (app.is_role('admin','logistics_manager')) with check (app.is_role('admin','logistics_manager'));
create policy inspection_templates_write on public.inspection_templates for all to authenticated using (app.is_role('admin','logistics_manager','maintenance_engineer','hse_inspector')) with check (app.is_role('admin','logistics_manager','maintenance_engineer','hse_inspector'));
create policy notification_templates_write on public.notification_templates for all to authenticated using (app.is_role('admin')) with check (app.is_role('admin'));

create policy tuv_write on public.tuv_certificates for all to authenticated
  using (app.is_role('admin','logistics_manager','maintenance_engineer','hse_inspector'))
  with check (app.is_role('admin','logistics_manager','maintenance_engineer','hse_inspector'));
create policy assignments_write on public.equipment_assignments for all to authenticated
  using (app.is_role('admin','logistics_manager','fleet_supervisor')) with check (app.is_role('admin','logistics_manager','fleet_supervisor'));
create policy inspections_write on public.inspections for all to authenticated
  using (app.is_role('admin','maintenance_engineer','hse_inspector','logistics_manager')) with check (app.is_role('admin','maintenance_engineer','hse_inspector','logistics_manager'));
create policy maintenance_write on public.maintenance_records for all to authenticated
  using (app.is_role('admin','maintenance_engineer','logistics_manager')) with check (app.is_role('admin','maintenance_engineer','logistics_manager'));
create policy safety_write on public.safety_issues for all to authenticated
  using (app.is_role('admin','hse_inspector','logistics_manager')) with check (app.is_role('admin','hse_inspector','logistics_manager'));
create policy status_history_insert on public.equipment_status_history for insert to authenticated
  with check (app.is_role('admin','logistics_manager','fleet_supervisor'));
create policy daily_write on public.daily_equipment_status for all to authenticated
  using (app.is_role('admin','logistics_manager','fleet_supervisor')) with check (app.is_role('admin','logistics_manager','fleet_supervisor'));

-- ---- equipment: readers see everything; a driver sees only equipment assigned to them
create policy equipment_read on public.equipment for select to authenticated
  using (app.is_role('admin','logistics_manager','fleet_supervisor','maintenance_engineer','hse_inspector','viewer')
         or (app.is_role('driver') and assigned_driver_id = app.current_driver()));
create policy equipment_insert on public.equipment for insert to authenticated with check (app.is_role('admin','logistics_manager'));
create policy equipment_update on public.equipment for update to authenticated
  using (app.is_role('admin','logistics_manager','fleet_supervisor')) with check (app.is_role('admin','logistics_manager','fleet_supervisor'));
create policy equipment_delete on public.equipment for delete to authenticated using (app.is_role('admin'));

-- ---- people (contact data): managers and supervisors; a driver only their own row
create policy drivers_read on public.drivers for select to authenticated
  using (app.is_role('admin','logistics_manager','fleet_supervisor') or (app.is_role('driver') and id = app.current_driver()));
create policy drivers_write on public.drivers for all to authenticated
  using (app.is_role('admin','logistics_manager')) with check (app.is_role('admin','logistics_manager'));
create policy operators_read on public.operators for select to authenticated using (app.is_role('admin','logistics_manager','fleet_supervisor'));
create policy operators_write on public.operators for all to authenticated
  using (app.is_role('admin','logistics_manager')) with check (app.is_role('admin','logistics_manager'));

-- ---- location data: restricted role set; drivers see/insert only their own
create policy locations_read on public.equipment_locations for select to authenticated
  using (app.is_role('admin','logistics_manager','fleet_supervisor') or (app.is_role('driver') and driver_id = app.current_driver()));

-- Manual updates by managers need no driver consent (they describe where equipment is). Anything attributed to a
-- driver (web check-in / WhatsApp / device) requires an active, unrevoked consent record for that driver.
create policy locations_insert on public.equipment_locations for insert to authenticated
  with check (
    (source = 'manual' and app.is_role('admin','logistics_manager','fleet_supervisor'))
    or (
      driver_id is not null
      and (app.is_role('admin','logistics_manager','fleet_supervisor') or (app.is_role('driver') and driver_id = app.current_driver()))
      and exists (select 1 from public.location_permissions p where p.driver_id = equipment_locations.driver_id and p.granted and p.revoked_at is null)
    )
  );
create policy locations_delete on public.equipment_locations for delete to authenticated using (app.is_role('admin'));

create policy permissions_read on public.location_permissions for select to authenticated
  using (app.is_role('admin','logistics_manager','fleet_supervisor') or (app.is_role('driver') and driver_id = app.current_driver()));
-- A driver controls their own consent (grant / withdraw); managers can record paper consent.
create policy permissions_insert on public.location_permissions for insert to authenticated
  with check (app.is_role('admin','logistics_manager') or (app.is_role('driver') and driver_id = app.current_driver()));
create policy permissions_update on public.location_permissions for update to authenticated
  using (app.is_role('admin') or (app.is_role('driver') and driver_id = app.current_driver()))
  with check (app.is_role('admin') or (app.is_role('driver') and driver_id = app.current_driver()));

create policy checkins_read on public.driver_checkins for select to authenticated
  using (app.is_role('admin','logistics_manager','fleet_supervisor') or (app.is_role('driver') and driver_id = app.current_driver()));
create policy checkins_insert on public.driver_checkins for insert to authenticated
  with check (app.is_role('admin','logistics_manager','fleet_supervisor') or (app.is_role('driver') and driver_id = app.current_driver()));

-- ---- messaging / notifications / sync (writes come from Netlify Functions using the service role)
create policy whatsapp_read on public.whatsapp_messages for select to authenticated using (app.is_role('admin','logistics_manager','fleet_supervisor'));
create policy notification_logs_read on public.notification_logs for select to authenticated using (app.is_role('admin','logistics_manager'));
create policy sp_logs_read on public.sharepoint_sync_logs for select to authenticated using (app.is_role('admin','logistics_manager'));

-- ---- documents
create policy documents_read on public.equipment_documents for select to authenticated
  using (app.is_role('admin','logistics_manager','fleet_supervisor','maintenance_engineer','hse_inspector')
         or (app.is_role('driver') and driver_id = app.current_driver()));
create policy documents_insert on public.equipment_documents for insert to authenticated
  with check (app.is_role('admin','logistics_manager','fleet_supervisor','maintenance_engineer','hse_inspector') or (app.is_role('driver') and driver_id = app.current_driver()));
create policy documents_update on public.equipment_documents for update to authenticated
  using (app.is_role('admin','logistics_manager','maintenance_engineer','hse_inspector')) with check (app.is_role('admin','logistics_manager','maintenance_engineer','hse_inspector'));
create policy documents_delete on public.equipment_documents for delete to authenticated using (app.is_role('admin'));

-- ---- imports, audit, approvals, saved filters, users, settings
create policy imports_read on public.import_batches for select to authenticated using (app.is_role('admin','logistics_manager'));
create policy imports_insert on public.import_batches for insert to authenticated with check (app.is_role('admin','logistics_manager'));

create policy audit_read on public.audit_logs for select to authenticated using (app.is_role('admin','logistics_manager'));
create policy audit_insert on public.audit_logs for insert to authenticated with check (app.current_role() is not null);

create policy approvals_read on public.pending_approvals for select to authenticated
  using (app.is_role('admin','logistics_manager','fleet_supervisor') or (app.is_role('driver') and driver_id = app.current_driver()));
create policy approvals_insert on public.pending_approvals for insert to authenticated with check (app.current_role() is not null);
create policy approvals_update on public.pending_approvals for update to authenticated
  using (app.is_role('admin','logistics_manager','fleet_supervisor')) with check (app.is_role('admin','logistics_manager','fleet_supervisor'));

create policy saved_filters_all on public.saved_filters for all to authenticated
  using (owner = coalesce((select email from public.users_profiles where id = auth.uid()), '')) with check (owner = coalesce((select email from public.users_profiles where id = auth.uid()), ''));

create policy users_read_self on public.users_profiles for select to authenticated using (id = auth.uid() or app.is_role('admin'));
create policy users_admin_write on public.users_profiles for all to authenticated using (app.is_role('admin')) with check (app.is_role('admin'));

create policy settings_read on public.system_settings for select to authenticated using (app.current_role() is not null);
create policy settings_write on public.system_settings for all to authenticated using (app.is_role('admin')) with check (app.is_role('admin'));

-- ---- new users start with the least-privileged role until an admin promotes them
create or replace function app.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.users_profiles(id, full_name, email, role, active)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)), new.email,
          case when (select count(*) from public.users_profiles) = 0 then 'admin' else 'viewer' end, true)
  on conflict (id) do nothing;
  return new;
end $$;
-- Supabase only: auth.users exists there. Guarded so the schema also loads on a plain Postgres.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'users') then
    drop trigger if exists on_auth_user_created on auth.users;
    create trigger on_auth_user_created after insert on auth.users for each row execute function app.handle_new_user();
  end if;
end $$;

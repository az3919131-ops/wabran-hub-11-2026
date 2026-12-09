-- Private document bucket + storage policies + realtime. Supabase-only objects, each guarded so the file is safe to re-run.

-- 1) private bucket for certificates, reports, photos (10 MB, PDF/JPG/PNG only)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fleet-documents', 'fleet-documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];

-- 2) storage policies: object path = <equipment_id>/<file>. Roles that may read documents may read files;
--    a driver may only touch files under the id of equipment assigned to them. Deletes: admin only.
drop policy if exists fleet_docs_read on storage.objects;
create policy fleet_docs_read on storage.objects for select to authenticated
  using (bucket_id = 'fleet-documents' and (
    app.is_role('admin','logistics_manager','fleet_supervisor','maintenance_engineer','hse_inspector')
    or (app.is_role('driver') and exists (select 1 from public.equipment e where e.id::text = (storage.foldername(name))[1] and e.assigned_driver_id = app.current_driver()))));

drop policy if exists fleet_docs_insert on storage.objects;
create policy fleet_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'fleet-documents' and (
    app.is_role('admin','logistics_manager','fleet_supervisor','maintenance_engineer','hse_inspector')
    or (app.is_role('driver') and exists (select 1 from public.equipment e where e.id::text = (storage.foldername(name))[1] and e.assigned_driver_id = app.current_driver()))));

drop policy if exists fleet_docs_delete on storage.objects;
create policy fleet_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'fleet-documents' and app.is_role('admin'));

-- 3) realtime: every device sees updates immediately (RLS still applies to the change stream)
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    for t in select unnest(array['equipment','tuv_certificates','equipment_locations','equipment_assignments','daily_equipment_status','pending_approvals','whatsapp_messages','maintenance_records','inspections','safety_issues','equipment_documents','drivers','operators','notification_logs','sharepoint_sync_logs','system_settings'])
    loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then null;
      end;
    end loop;
  end if;
end $$;

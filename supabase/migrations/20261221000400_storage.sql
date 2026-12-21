-- NRI property app: private buckets for photos and documents.
-- Paths start with the property id: '<property_id>/<anything>'.
-- Personal ID documents go under 'profile/<user_id>/<anything>'.

insert into storage.buckets (id, name, public)
values ('photos', 'photos', false), ('documents', 'documents', false)
on conflict (id) do nothing;

create or replace function public.can_see_storage_path(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  head text := split_part(p_name, '/', 1);
begin
  if head = 'profile' then
    return split_part(p_name, '/', 2) = auth.uid()::text or public.is_staff();
  end if;
  if head !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return public.is_staff();
  end if;
  return public.can_see_property(head::uuid);
end $$;

create policy app_files_select on storage.objects for select to authenticated
  using (bucket_id in ('photos', 'documents') and public.can_see_storage_path(name));

create policy app_files_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('photos', 'documents') and public.can_see_storage_path(name));

create policy app_files_delete on storage.objects for delete to authenticated
  using (bucket_id in ('photos', 'documents') and public.is_staff());

-- A PAN is sensitive. Profiles can be read by managers, owners and tenants
-- who work together, but the PAN column only by its owner and the office.
revoke select on public.profiles from authenticated;
grant select (id, role, full_name, phone, email, country, time_zone, id_verified_at, pan_verified_at,
              verification_note, created_at, updated_at)
  on public.profiles to authenticated;

create or replace function public.my_pan() returns text
language sql stable security definer set search_path = '' as $$
  select pan_number from public.profiles where id = auth.uid()
$$;

create or replace function public.owner_pan(p_owner uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office can read an owner''s PAN' using errcode = '42501';
  end if;
  return (select pan_number from public.profiles where id = p_owner);
end $$;

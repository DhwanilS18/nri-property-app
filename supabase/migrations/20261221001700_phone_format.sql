-- Supabase Auth stores phone numbers without the leading '+'. Profiles keep
-- them in E.164 (+14165550101) so the apps and the import match them.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, role, full_name, phone, email, country, time_zone)
  values (
    new.id,
    case when meta->>'role' = 'tenant' then 'tenant'::public.user_role else 'owner'::public.user_role end,
    meta->>'full_name',
    case when coalesce(new.phone, '') = '' then null
         when left(new.phone, 1) = '+' then new.phone
         else '+' || new.phone end,
    nullif(new.email, ''),
    meta->>'country',
    meta->>'time_zone'
  );
  return new;
end $$;

update public.profiles set phone = '+' || phone where phone is not null and phone <> '' and left(phone, 1) <> '+';

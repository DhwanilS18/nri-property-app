-- Sprint 1: owner sign-up and verification (O1), add property (O2),
-- office records (A1) and job assignment (A7).

-- ---------------------------------------------------------------------------
-- O1: verification. Owners upload ID and PAN; the office (later Setu) checks
-- them. An owner's verification state is derived, never typed in.
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column pan_number text check (pan_number is null or pan_number ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  add column verification_note text;          -- why the office sent documents back

create view public.owner_verification with (security_invoker = true) as
  select p.id as owner_id,
         p.full_name,
         p.country,
         p.time_zone,
         (p.full_name is not null and p.country is not null and p.time_zone is not null) as profile_complete,
         exists (select 1 from public.documents d where d.profile_id = p.id and d.kind = 'id_proof') as id_uploaded,
         exists (select 1 from public.documents d where d.profile_id = p.id and d.kind = 'pan') as pan_uploaded,
         p.id_verified_at,
         p.pan_verified_at,
         p.verification_note,
         case
           when p.id_verified_at is not null and p.pan_verified_at is not null then 'verified'
           when exists (select 1 from public.documents d where d.profile_id = p.id and d.kind = 'id_proof')
            and exists (select 1 from public.documents d where d.profile_id = p.id and d.kind = 'pan')
             then 'in_review'
           else 'documents_needed'
         end as status
    from public.profiles p
   where p.role = 'owner';

-- Office marks an owner's ID and PAN as checked, or sends them back with a note.
create or replace function public.verify_owner(p_owner uuid, p_ok boolean, p_note text default null)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  pr public.profiles;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office can verify owners' using errcode = '42501';
  end if;
  if not p_ok and coalesce(btrim(p_note), '') = '' then
    raise exception 'Say what the owner needs to fix' using errcode = '22023';
  end if;
  update public.profiles
     set id_verified_at = case when p_ok then now() else null end,
         pan_verified_at = case when p_ok then now() else null end,
         verification_note = case when p_ok then null else p_note end
   where id = p_owner and role = 'owner'
  returning * into pr;
  if pr.id is null then
    raise exception 'Owner not found' using errcode = 'P0002';
  end if;
  return pr;
end $$;

-- A new ID or PAN upload goes back into review: it clears that document's
-- check and any note asking the owner to fix it.
create or replace function public.reset_verification_on_upload() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.profile_id is not null and new.kind in ('id_proof', 'pan') then
    perform set_config('app.verification_reset', 'on', true);
    update public.profiles
       set verification_note = null,
           id_verified_at = case when new.kind = 'id_proof' then null else id_verified_at end,
           pan_verified_at = case when new.kind = 'pan' then null else pan_verified_at end
     where id = new.profile_id;
    perform set_config('app.verification_reset', 'off', true);
  end if;
  return null;
end $$;

create trigger reset_verification_on_upload after insert on public.documents
  for each row execute function public.reset_verification_on_upload();

-- ---------------------------------------------------------------------------
-- O2: owners add their own property photos and say who holds the keys,
-- while the property is still being onboarded.
-- ---------------------------------------------------------------------------
create policy photos_owner_insert on public.photos for insert to authenticated with check (
  uploaded_by = auth.uid()
  and job_id is null and repair_request_id is null and checklist_item_id is null
  and public.owns_property(property_id)
);

create policy keys_owner_insert on public.keys for insert to authenticated with check (
  exists (select 1 from public.properties p
          where p.id = keys.property_id and p.owner_id = auth.uid() and p.status = 'onboarding')
);

-- ---------------------------------------------------------------------------
-- A7: checklist templates and job assignment
-- ---------------------------------------------------------------------------
create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  job_type public.job_type not null,
  position smallint not null,
  room text not null,
  item text not null,
  photo_required boolean not null default true,
  unique (job_type, position)
);
alter table public.checklist_templates enable row level security;
grant select, insert, update, delete on public.checklist_templates to authenticated;
create policy templates_select on public.checklist_templates for select to authenticated
  using (public.app_role() in ('field', 'office', 'admin'));
create policy templates_write on public.checklist_templates for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- A starting onboarding checklist. The pilot's real checklists replace it in sprint 3.
insert into public.checklist_templates (job_type, position, room, item, photo_required) values
  ('onboarding_inspection', 1, 'Entrance', 'Main door, locks and keys', true),
  ('onboarding_inspection', 2, 'Living room', 'Walls, floor and ceiling', true),
  ('onboarding_inspection', 3, 'Living room', 'Windows, switches and fans', true),
  ('onboarding_inspection', 4, 'Kitchen', 'Taps, sink and drainage', true),
  ('onboarding_inspection', 5, 'Kitchen', 'Platform, cabinets and gas line', true),
  ('onboarding_inspection', 6, 'Bedrooms', 'Walls, floor, wardrobes and windows', true),
  ('onboarding_inspection', 7, 'Bathrooms', 'Taps, flush, geyser and leaks', true),
  ('onboarding_inspection', 8, 'Balcony', 'Railings, drainage and seepage', true),
  ('onboarding_inspection', 9, 'Utilities', 'Electricity and water meters (readings)', true),
  ('onboarding_inspection', 10, 'Society', 'Parking, lift and society office contact', false);

-- Copies the template for a job's type into its checklist.
create or replace function public.fill_checklist_from_template() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.checklist_items (job_id, position, room, item, photo_required)
  select new.id, t.position, t.room, t.item, t.photo_required
    from public.checklist_templates t
   where t.job_type = new.type
   order by t.position;
  return null;
end $$;

create trigger fill_checklist_from_template after insert on public.jobs
  for each row execute function public.fill_checklist_from_template();

-- Office assigns a property's named field manager. The first assignment of a
-- property in onboarding books its onboarding inspection.
create or replace function public.assign_manager(p_property uuid, p_manager uuid, p_due_on date default null)
returns public.properties
language plpgsql security definer set search_path = '' as $$
declare
  prop public.properties;
  mgr_role public.user_role;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office can assign managers' using errcode = '42501';
  end if;
  select role into mgr_role from public.profiles where id = p_manager;
  if mgr_role is distinct from 'field' then
    raise exception 'A property''s manager must be a field manager' using errcode = '22023';
  end if;

  update public.properties set manager_id = p_manager where id = p_property returning * into prop;
  if prop.id is null then
    raise exception 'Property not found' using errcode = 'P0002';
  end if;

  if prop.status = 'onboarding' then
    -- Move any open onboarding inspection to the new manager, or book one.
    update public.jobs set assignee_id = p_manager
     where property_id = p_property and type = 'onboarding_inspection' and status = 'scheduled';
    if not found and not exists (select 1 from public.jobs
                                  where property_id = p_property and type = 'onboarding_inspection'
                                    and status in ('in_progress', 'done')) then
      insert into public.jobs (property_id, type, assignee_id, due_on)
      values (p_property, 'onboarding_inspection', p_manager, coalesce(p_due_on, current_date + 7));
    end if;
  end if;
  return prop;
end $$;

-- Office gives a job to a field manager, or takes it back (null).
create or replace function public.assign_job(p_job uuid, p_assignee uuid)
returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare
  j public.jobs;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office can assign jobs' using errcode = '42501';
  end if;
  if p_assignee is not null
     and (select role from public.profiles where id = p_assignee) is distinct from 'field' then
    raise exception 'Jobs go to field managers' using errcode = '22023';
  end if;
  update public.jobs set assignee_id = p_assignee
   where id = p_job and status in ('scheduled', 'in_progress')
  returning * into j;
  if j.id is null then
    raise exception 'Open job not found' using errcode = 'P0002';
  end if;
  return j;
end $$;

-- Field managers listed with their workload, for the office's assign menus.
-- The revenue plan's target is about 60 homes per field manager.
create view public.field_workload with (security_invoker = true) as
  select p.id, p.full_name, p.phone,
         (select count(*) from public.properties pr where pr.manager_id = p.id
            and pr.status <> 'offboarded') as homes,
         (select count(*) from public.jobs j where j.assignee_id = p.id
            and j.status in ('scheduled', 'in_progress')) as open_jobs
    from public.profiles p
   where p.role = 'field';

grant select on public.owner_verification, public.field_workload to authenticated;
grant execute on all functions in schema public to authenticated;

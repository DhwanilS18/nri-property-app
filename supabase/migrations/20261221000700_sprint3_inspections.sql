-- Sprint 3: scheduled inspections (quarterly for rented homes, monthly for
-- empty ones), checklists, the key log, and telling owners when a report
-- is ready.

-- ---------------------------------------------------------------------------
-- Checklist templates for the other inspection types. The pilot's real
-- checklists replace these when we have them.
-- ---------------------------------------------------------------------------
insert into public.checklist_templates (job_type, position, room, item, photo_required) values
  ('quarterly_inspection', 1, 'Entrance', 'Main door and locks', true),
  ('quarterly_inspection', 2, 'Living room', 'Walls, ceiling and floor: damp, cracks, damage', true),
  ('quarterly_inspection', 3, 'Kitchen', 'Taps, sink, drainage and gas line', true),
  ('quarterly_inspection', 4, 'Bedrooms', 'Walls, windows and fittings', true),
  ('quarterly_inspection', 5, 'Bathrooms', 'Leaks, flush, geyser and tiles', true),
  ('quarterly_inspection', 6, 'Balcony', 'Drainage and seepage', true),
  ('quarterly_inspection', 7, 'Tenant', 'Any issues the tenant raised', false),
  ('vacant_inspection', 1, 'Entrance', 'Door, locks and signs of entry', true),
  ('vacant_inspection', 2, 'Whole home', 'Dust, pests and smells', true),
  ('vacant_inspection', 3, 'Kitchen and bathrooms', 'Run taps and flush; check for leaks', true),
  ('vacant_inspection', 4, 'Walls and ceilings', 'Damp, seepage and cracks', true),
  ('vacant_inspection', 5, 'Utilities', 'Electricity and water meters (readings)', true),
  ('vacant_inspection', 6, 'Mail and bills', 'Collect post; note bills due', false),
  ('move_in', 1, 'Entrance', 'Main door, locks and keys handed over', true),
  ('move_in', 2, 'Living room', 'Walls, floor, fans, lights and switches', true),
  ('move_in', 3, 'Kitchen', 'Platform, taps, cabinets and appliances', true),
  ('move_in', 4, 'Bedrooms', 'Walls, wardrobes, fans and windows', true),
  ('move_in', 5, 'Bathrooms', 'Taps, flush, geyser and fittings', true),
  ('move_in', 6, 'Utilities', 'Meter readings on the move-in day', true),
  ('move_out', 1, 'Entrance', 'Main door, locks and keys returned', true),
  ('move_out', 2, 'Living room', 'Walls, floor, fans, lights and switches', true),
  ('move_out', 3, 'Kitchen', 'Platform, taps, cabinets and appliances', true),
  ('move_out', 4, 'Bedrooms', 'Walls, wardrobes, fans and windows', true),
  ('move_out', 5, 'Bathrooms', 'Taps, flush, geyser and fittings', true),
  ('move_out', 6, 'Utilities', 'Meter readings on the move-out day', true)
on conflict (job_type, position) do nothing;

-- ---------------------------------------------------------------------------
-- Scheduling: one open inspection per home, due 3 months after the last one
-- for rented homes and 1 month for empty ones. Safe to run any number of
-- times a day; the backend runs it daily.
-- ---------------------------------------------------------------------------
create or replace function public.schedule_inspections(p_today date default current_date)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  made integer := 0;
  prop record;
  kind public.job_type;
  every interval;
  last_done date;
  due date;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office or the backend can schedule inspections' using errcode = '42501';
  end if;

  for prop in
    select p.id, p.status, p.manager_id
      from public.properties p
     where p.status in ('vacant', 'listed', 'rented')
  loop
    if prop.status = 'rented' then
      kind := 'quarterly_inspection'; every := interval '3 months';
    else
      kind := 'vacant_inspection'; every := interval '1 month';
    end if;

    -- Skip homes that already have an open inspection of any kind.
    continue when exists (
      select 1 from public.jobs j
       where j.property_id = prop.id and j.status in ('scheduled', 'in_progress')
         and j.type in ('onboarding_inspection', 'quarterly_inspection', 'vacant_inspection', 'move_in', 'move_out'));

    select max(coalesce(j.completed_at, j.created_at))::date into last_done
      from public.jobs j
     where j.property_id = prop.id and j.status = 'done'
       and j.type in ('onboarding_inspection', 'quarterly_inspection', 'vacant_inspection', 'move_in');

    due := coalesce((last_done + every)::date, p_today);
    -- Book it two weeks ahead so the manager can plan the visit.
    continue when due > p_today + 14;

    insert into public.jobs (property_id, type, assignee_id, due_on)
    values (prop.id, kind, prop.manager_id, greatest(due, p_today));
    made := made + 1;
  end loop;
  return made;
end $$;

-- Run daily at 06:00 IST where pg_cron is available (it is on Supabase).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('schedule-inspections', '30 0 * * *', 'select public.schedule_inspections()');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- O7: tell the owner the moment an inspection report is ready.
-- ---------------------------------------------------------------------------
create or replace function public.on_inspection_done() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  prop public.properties;
  issues integer;
begin
  if new.status <> 'done' or old.status = 'done'
     or new.type not in ('onboarding_inspection', 'quarterly_inspection', 'vacant_inspection', 'move_in', 'move_out') then
    return null;
  end if;
  select * into prop from public.properties where id = new.property_id;
  select count(*) into issues from public.checklist_items where job_id = new.id and condition = 'issue';
  perform public.notify(prop.owner_id, prop.id, 'report_ready',
    initcap(replace(new.type::text, '_', ' ')) || ' report is ready',
    case when issues = 0 then 'Everything looked fine.'
         when issues = 1 then '1 item needs attention.'
         else issues || ' items need attention.' end,
    '/report/' || new.id);
  return null;
end $$;

create trigger on_inspection_done after update of status on public.jobs
  for each row execute function public.on_inspection_done();

-- KPI: share of inspection reports delivered within 24 hours of the visit
-- start (target: every report).
create view public.inspection_kpis with (security_invoker = true) as
  select date_trunc('month', j.completed_at)::date as month,
         count(*) as inspections,
         count(*) filter (where j.completed_at - coalesce(j.started_at, j.completed_at) <= interval '24 hours') as within_24h,
         count(*) filter (where j.completed_at::date > j.due_on) as late
    from public.jobs j
   where j.status = 'done'
     and j.type in ('onboarding_inspection', 'quarterly_inspection', 'vacant_inspection', 'move_in', 'move_out')
   group by 1;

-- ---------------------------------------------------------------------------
-- F4: key log. Every hand-over is recorded; the key shows who has it now.
-- ---------------------------------------------------------------------------
create or replace function public.hand_over_key(p_key uuid, p_to_holder uuid default null, p_to_name text default null)
returns public.keys
language plpgsql security definer set search_path = '' as $$
declare
  k public.keys;
  from_text text;
  to_text text;
begin
  select * into k from public.keys where id = p_key for update;
  if k.id is null or not (public.is_staff() or public.manages_property(k.property_id)) then
    raise exception 'Key not found' using errcode = 'P0002';
  end if;
  if p_to_holder is null and coalesce(btrim(p_to_name), '') = '' then
    raise exception 'Say who has the key now' using errcode = '22023';
  end if;
  -- Keys go to a tenant only once their agreement is signed and police
  -- registration is recorded.
  if p_to_holder is not null and (select role from public.profiles where id = p_to_holder) = 'tenant'
     and not exists (select 1 from public.tenancies t
                      where t.property_id = k.property_id and t.tenant_id = p_to_holder
                        and t.agreement_signed_at is not null and t.police_registered_at is not null) then
    raise exception 'Keys can be handed over only after the agreement is signed and police registration is recorded'
      using errcode = '23514';
  end if;

  from_text := coalesce((select full_name from public.profiles where id = k.holder_id), k.holder_name, 'unknown');
  to_text := coalesce((select full_name from public.profiles where id = p_to_holder), btrim(p_to_name));

  insert into public.key_events (key_id, from_holder, to_holder, recorded_by)
  values (k.id, from_text, to_text, auth.uid());

  update public.keys
     set holder_id = p_to_holder, holder_name = case when p_to_holder is null then btrim(p_to_name) end, held_since = now()
   where id = k.id
  returning * into k;
  return k;
end $$;

grant select on public.inspection_kpis to authenticated;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.notify(uuid, uuid, text, text, text, text) from public, anon, authenticated;

-- Tighter limits on what owners and field managers can edit, and the
-- tenant's move-out notice (T6).

-- Owners edit their home's details, plan and emergency limit (O6); fees,
-- signing stamps and status dates are the office's.
create or replace function public.guard_property() returns trigger
language plpgsql as $$
declare
  owner_editable text[] := array['title', 'address_line', 'area', 'city', 'pincode', 'latitude', 'longitude',
                                 'property_type', 'bedrooms', 'size_sqft', 'society_name', 'society_contacts',
                                 'bills', 'plan', 'emergency_limit_inr', 'updated_at'];
begin
  if public.is_trusted() or public.is_staff() then return new; end if;
  if tg_op = 'INSERT' then
    if new.manager_id is not null or new.status <> 'onboarding' or new.management_signed_at is not null
       or new.listed_at is not null or new.offboarded_at is not null then
      raise exception 'A new property starts in onboarding without a manager' using errcode = '42501';
    end if;
    new.home_care_fee_inr := 1999;
    return new;
  end if;
  if (to_jsonb(new) - owner_editable) is distinct from (to_jsonb(old) - owner_editable) then
    raise exception 'Only the office can change the owner, manager, status, fees or signing records' using errcode = '42501';
  end if;
  if new.emergency_limit_inr < 0 or new.emergency_limit_inr > 25000 then
    raise exception 'The emergency limit must be between ₹0 and ₹25,000' using errcode = '23514';
  end if;
  return new;
end $$;

-- A field manager moves their own job along; the office decides what the job is.
create or replace function public.guard_job_fields() returns trigger
language plpgsql as $$
declare
  field_editable text[] := array['status', 'scheduled_at', 'started_at', 'completed_at', 'notes', 'vendor_id', 'updated_at'];
begin
  if public.is_trusted() or public.is_staff() then return new; end if;
  if (to_jsonb(new) - field_editable) is distinct from (to_jsonb(old) - field_editable) then
    raise exception 'Ask the office to change the job''s home, type, date or assignee' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_job_fields before update on public.jobs
  for each row execute function public.guard_job_fields();

-- T6: the tenant gives notice and the move-out check is booked.
create or replace function public.give_notice(p_move_out_on date) returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare
  t public.tenancies;
  p public.properties;
  j public.jobs;
begin
  select * into t from public.tenancies
   where tenant_id = auth.uid() and status = 'active' order by start_on desc limit 1 for update;
  if t.id is null then raise exception 'No active tenancy to give notice on' using errcode = 'P0002'; end if;
  if p_move_out_on < current_date + 30 then
    raise exception 'Your agreement needs one month''s notice: choose a date from % on', to_char(current_date + 30, 'DD Mon YYYY')
      using errcode = '22023';
  end if;
  select * into p from public.properties where id = t.property_id;

  update public.tenancies set status = 'notice', notice_given_on = current_date where id = t.id;
  insert into public.jobs (property_id, tenancy_id, type, assignee_id, due_on)
  values (t.property_id, t.id, 'move_out', p.manager_id, least(p_move_out_on, t.end_on))
  returning * into j;

  perform public.notify(p.owner_id, p.id, 'tenant_notice', 'Your tenant has given notice',
    'Moving out on ' || to_char(j.due_on, 'FMDD Mon YYYY') || '. We will start finding the next tenant.', '/property/' || p.id);
  perform public.notify(p.manager_id, p.id, 'tenant_notice', 'Tenant gave notice',
    'Move-out check booked for ' || to_char(j.due_on, 'FMDD Mon') || '.', '/inspection/' || j.id);
  return j;
end $$;

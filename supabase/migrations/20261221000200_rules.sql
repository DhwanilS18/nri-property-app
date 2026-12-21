-- NRI property app: helper functions, sign-up, and the business rules from the
-- MVP doc's acceptance criteria. These rules live in the database so no app,
-- bug or script can skip them.

-- ---------------------------------------------------------------------------
-- Who is asking
-- ---------------------------------------------------------------------------

-- The caller's role, or null for anonymous and backend (service) calls.
create or replace function public.app_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.app_role() in ('office', 'admin'), false)
$$;

-- Backend calls (migrations, service role, edge functions) and admins.
create or replace function public.is_trusted() returns boolean
language sql stable security definer set search_path = '' as $$
  select session_user not in ('authenticated', 'anon')
         and current_setting('role', true) not in ('authenticated', 'anon')
      or coalesce(public.app_role() = 'admin', false)
$$;

create or replace function public.owns_property(p_property uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.properties where id = p_property and owner_id = auth.uid())
$$;

-- The property's named manager, or a field manager with a job there.
create or replace function public.manages_property(p_property uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.properties where id = p_property and manager_id = auth.uid())
      or exists (select 1 from public.jobs where property_id = p_property and assignee_id = auth.uid()
                 and status in ('scheduled', 'in_progress'))
$$;

create or replace function public.is_tenant_of(p_property uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenancies
                 where property_id = p_property and tenant_id = auth.uid()
                   and status in ('signed', 'active', 'notice'))
$$;

create or replace function public.can_see_property(p_property uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_staff() or public.owns_property(p_property)
      or public.manages_property(p_property) or public.is_tenant_of(p_property)
$$;

-- ---------------------------------------------------------------------------
-- Sign-up: every new auth user gets a profile. People can only sign
-- themselves up as an owner or a tenant; staff roles are set by an admin.
-- ---------------------------------------------------------------------------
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
    new.phone,
    new.email,
    meta->>'country',
    meta->>'time_zone'
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Nobody can change their own role or verification stamps.
create or replace function public.guard_profile() returns trigger
language plpgsql as $$
begin
  if public.is_trusted() or current_setting('app.verification_reset', true) = 'on' then return new; end if;
  if new.role is distinct from old.role then
    raise exception 'Only an admin can change a role' using errcode = '42501';
  end if;
  if not public.is_staff() and (new.id_verified_at is distinct from old.id_verified_at
                                or new.pan_verified_at is distinct from old.pan_verified_at) then
    raise exception 'Verification is set by the system' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger guard_profile before update on public.profiles
  for each row execute function public.guard_profile();

-- Owners edit their property's details, but the office assigns managers and
-- moves the property through its states.
create or replace function public.guard_property() returns trigger
language plpgsql as $$
begin
  if public.is_trusted() or public.is_staff() then return new; end if;
  if tg_op = 'INSERT' then
    if new.manager_id is not null or new.status <> 'onboarding' then
      raise exception 'A new property starts in onboarding without a manager' using errcode = '42501';
    end if;
  elsif new.owner_id is distinct from old.owner_id
     or new.manager_id is distinct from old.manager_id
     or new.status is distinct from old.status then
    raise exception 'Only the office can change the owner, manager or status' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger guard_property before insert or update on public.properties
  for each row execute function public.guard_property();

-- ---------------------------------------------------------------------------
-- Approvals are a permanent record: who approved, when, and the amount.
-- ---------------------------------------------------------------------------
create or replace function public.approvals_are_permanent() returns trigger
language plpgsql as $$
begin
  raise exception 'Approvals cannot be changed or deleted' using errcode = '42501';
end $$;

create trigger approvals_are_permanent before update or delete on public.approvals
  for each row execute function public.approvals_are_permanent();

-- ---------------------------------------------------------------------------
-- Quotes: total follows the lines; lines are frozen once the owner sees it.
-- ---------------------------------------------------------------------------
create or replace function public.guard_quote_lines() returns trigger
language plpgsql as $$
declare
  q_id uuid := coalesce(new.quote_id, old.quote_id);
  q_status public.quote_status;
begin
  select status into q_status from public.quotes where id = q_id;
  if q_status is not null and q_status <> 'draft' and not public.is_trusted() then
    raise exception 'A quote cannot be changed after it is sent to the owner' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

create trigger guard_quote_lines before insert or update or delete on public.quote_lines
  for each row execute function public.guard_quote_lines();

create or replace function public.sum_quote_lines() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  q_id uuid := coalesce(new.quote_id, old.quote_id);
begin
  update public.quotes
     set total_inr = coalesce((select sum(amount_inr) from public.quote_lines where quote_id = q_id), 0)
   where id = q_id;
  return null;
end $$;

create trigger sum_quote_lines after insert or update or delete on public.quote_lines
  for each row execute function public.sum_quote_lines();

-- Quote status moves only through send_quote and decide_quote below.
create or replace function public.guard_quote() returns trigger
language plpgsql as $$
begin
  if public.is_trusted() or current_setting('app.quote_rpc', true) = 'on' then return new; end if;
  if tg_op = 'INSERT' and new.status <> 'draft' then
    raise exception 'A quote starts as a draft' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      raise exception 'Use send_quote or decide_quote to change a quote''s status' using errcode = '42501';
    end if;
    if old.status <> 'draft' and (new.total_inr is distinct from old.total_inr
                                  or new.vendor_id is distinct from old.vendor_id) then
      raise exception 'A quote cannot be changed after it is sent to the owner' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create trigger guard_quote before insert or update on public.quotes
  for each row execute function public.guard_quote();

-- Field manager or office sends a draft quote to the owner.
create or replace function public.send_quote(p_quote uuid) returns public.quotes
language plpgsql security definer set search_path = '' as $$
declare
  q public.quotes;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;
  if not (public.is_staff() or public.manages_property(q.property_id) or public.is_trusted()) then
    raise exception 'Only the office or the property''s manager can send a quote' using errcode = '42501';
  end if;
  if q.status not in ('draft', 'question') then
    raise exception 'Only a draft quote, or one the owner asked about, can be sent' using errcode = '22023';
  end if;
  if not exists (select 1 from public.quote_lines where quote_id = p_quote) then
    raise exception 'A quote needs at least one line' using errcode = '22023';
  end if;

  perform set_config('app.quote_rpc', 'on', true);
  update public.quotes set status = 'sent', sent_at = now() where id = p_quote returning * into q;
  perform set_config('app.quote_rpc', 'off', true);
  update public.repair_requests set status = 'awaiting_approval' where id = q.repair_request_id;
  return q;
end $$;

-- The owner approves, declines or asks a question about a quote. Records an
-- approval row with who, when and the amount.
create or replace function public.decide_quote(
  p_quote uuid, p_decision public.approval_decision, p_note text default null
) returns public.approvals
language plpgsql security definer set search_path = '' as $$
declare
  q public.quotes;
  a public.approvals;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or not public.owns_property(q.property_id) then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;
  if q.status <> 'sent' then
    raise exception 'This quote is not waiting for a decision' using errcode = '22023';
  end if;
  if p_decision = 'question' and coalesce(btrim(p_note), '') = '' then
    raise exception 'Write the question for the manager' using errcode = '22023';
  end if;

  insert into public.approvals (property_id, subject_type, subject_id, decision, amount_inr, note, decided_by)
  values (q.property_id, 'quote', q.id, p_decision, q.total_inr, p_note, auth.uid())
  returning * into a;

  perform set_config('app.quote_rpc', 'on', true);
  update public.quotes
     set status = case p_decision when 'approved' then 'approved'::public.quote_status
                                  when 'declined' then 'declined'::public.quote_status
                                  else 'question'::public.quote_status end
   where id = q.id;
  perform set_config('app.quote_rpc', 'off', true);

  update public.repair_requests
     set status = case p_decision when 'approved' then 'approved'::public.repair_status
                                  when 'declined' then 'declined'::public.repair_status
                                  else 'awaiting_approval'::public.repair_status end
   where id = q.repair_request_id;
  return a;
end $$;

-- ---------------------------------------------------------------------------
-- Tenant placement: owners only ever see applicants whose ID check passed.
-- ---------------------------------------------------------------------------
create or replace function public.id_check_passed(p_application uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.screenings
                 where application_id = p_application and kind = 'id_check' and status = 'passed')
$$;

create or replace function public.decide_application(
  p_application uuid, p_decision public.approval_decision, p_note text default null
) returns public.approvals
language plpgsql security definer set search_path = '' as $$
declare
  app public.applications;
  a public.approvals;
begin
  select * into app from public.applications where id = p_application for update;
  if app.id is null or not public.owns_property(app.property_id)
     or not public.id_check_passed(app.id) or app.status <> 'shortlisted' then
    raise exception 'Applicant not found on your shortlist' using errcode = 'P0002';
  end if;

  insert into public.approvals (property_id, subject_type, subject_id, decision, amount_inr, note, decided_by)
  values (app.property_id, 'application', app.id, p_decision, app.rent_offered_inr, p_note, auth.uid())
  returning * into a;

  if p_decision <> 'question' then
    perform set_config('app.application_rpc', 'on', true);
    update public.applications
       set status = case p_decision when 'approved' then 'approved'::public.application_status
                                    else 'rejected'::public.application_status end
     where id = app.id;
    perform set_config('app.application_rpc', 'off', true);
  end if;
  return a;
end $$;

-- ---------------------------------------------------------------------------
-- Keys go to a tenant only after the agreement is signed and police
-- registration is recorded.
-- ---------------------------------------------------------------------------
create or replace function public.guard_tenancy() returns trigger
language plpgsql as $$
begin
  if new.keys_handed_over_at is not null
     and (new.agreement_signed_at is null or new.police_registered_at is null) then
    raise exception 'Keys can be handed over only after the agreement is signed and police registration is recorded'
      using errcode = '23514';
  end if;
  if new.status = 'active' and new.keys_handed_over_at is null then
    raise exception 'A tenancy becomes active when the keys are handed over' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger guard_tenancy before insert or update on public.tenancies
  for each row execute function public.guard_tenancy();

-- ---------------------------------------------------------------------------
-- Jobs: no repair starts without approval; no inspection closes with a
-- required photo missing; no repair closes without before and after photos.
-- ---------------------------------------------------------------------------
create or replace function public.guard_job() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  rr public.repair_requests;
  prop public.properties;
  q public.quotes;
  missing integer;
begin
  -- Starting a vendor job
  if new.type = 'vendor_job' and new.status in ('in_progress', 'done')
     and (tg_op = 'INSERT' or old.status not in ('in_progress', 'done')) then
    select * into rr from public.repair_requests where id = new.repair_request_id;
    select * into prop from public.properties where id = new.property_id;

    if rr.status not in ('approved', 'in_progress') then
      -- Not approved: allowed only for an urgent job within the owner's emergency limit.
      select * into q from public.quotes
       where repair_request_id = rr.id and status = 'sent'
       order by sent_at desc limit 1;
      if rr.urgent and q.id is not null and prop.emergency_limit_inr > 0
         and q.total_inr <= prop.emergency_limit_inr then
        insert into public.approvals (property_id, subject_type, subject_id, decision, amount_inr, note, decided_by)
        values (prop.id, 'quote', q.id, 'approved', q.total_inr,
                'Approved under the owner''s emergency limit of ' || prop.emergency_limit_inr, prop.owner_id);
        perform set_config('app.quote_rpc', 'on', true);
        update public.quotes set status = 'approved' where id = q.id;
        perform set_config('app.quote_rpc', 'off', true);
      else
        raise exception 'This repair cannot start until the owner approves the quote'
          using errcode = '23514';
      end if;
    end if;
    update public.repair_requests set status = 'in_progress' where id = rr.id;
    new.started_at := coalesce(new.started_at, now());
  elsif new.status = 'in_progress' and (tg_op = 'INSERT' or old.status <> 'in_progress') then
    new.started_at := coalesce(new.started_at, now());
  end if;

  -- Finishing any job
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    if new.type = 'vendor_job' then
      if not exists (select 1 from public.photos
                      where phase = 'before' and (job_id = new.id or repair_request_id = new.repair_request_id))
         or not exists (select 1 from public.photos
                      where phase = 'after' and (job_id = new.id or repair_request_id = new.repair_request_id)) then
        raise exception 'A finished repair needs at least one before and one after photo' using errcode = '23514';
      end if;
      update public.repair_requests set status = 'done' where id = new.repair_request_id;
    elsif new.type <> 'showing' then
      select count(*) into missing
        from public.checklist_items ci
       where ci.job_id = new.id
         and (ci.condition is null
              or (ci.photo_required and not exists (select 1 from public.photos p where p.checklist_item_id = ci.id)));
      if missing > 0 then
        raise exception '% checklist item(s) still need a condition or a photo', missing using errcode = '23514';
      end if;
    end if;
    new.completed_at := coalesce(new.completed_at, now());
  end if;
  return new;
end $$;

create trigger guard_job before insert or update on public.jobs
  for each row execute function public.guard_job();

-- ---------------------------------------------------------------------------
-- Rent records: a tenant can only upload proof of payment.
-- ---------------------------------------------------------------------------
create or replace function public.guard_rent_record() returns trigger
language plpgsql as $$
begin
  if public.is_trusted() or public.is_staff() then return new; end if;
  if new.tenancy_id is distinct from old.tenancy_id or new.period is distinct from old.period
     or new.due_on is distinct from old.due_on or new.amount_inr is distinct from old.amount_inr
     or new.tds_inr is distinct from old.tds_inr
     or new.status not in ('due', 'proof_uploaded') then
    raise exception 'Tenants can only add proof of payment' using errcode = '42501';
  end if;
  if new.proof_document_id is not null or new.payment_ref is not null then
    new.status := 'proof_uploaded';
  end if;
  return new;
end $$;

create trigger guard_rent_record before update on public.rent_records
  for each row execute function public.guard_rent_record();

-- ---------------------------------------------------------------------------
-- Views the office app reads (they respect the caller's row-level security)
-- ---------------------------------------------------------------------------
create view public.overdue_jobs with (security_invoker = true) as
  select j.*, current_date - j.due_on as days_overdue
    from public.jobs j
   where j.status in ('scheduled', 'in_progress') and j.due_on < current_date;

create view public.renewals_due with (security_invoker = true) as
  select t.*, t.end_on - current_date as days_left
    from public.tenancies t
   where t.status in ('signed', 'active') and t.end_on - interval '60 days' <= current_date
     and t.end_on >= current_date;

-- Sprint 4: tenant placement. Invites (T1), applications and screening,
-- owner approval (O4), agreements and signatures (O3, T2), and the
-- compliance tracker (A4).
--
-- Signing is provider-neutral: a signature request gets a sign_url from the
-- e-sign provider (Leegality) once it is connected, and its webhook marks it
-- signed. Until then the office records signatures done on paper, so the
-- rules below still hold.

-- ---------------------------------------------------------------------------
-- T1: invites. The office or the manager invites an applicant after a
-- showing; accepting the invite opens their application.
-- ---------------------------------------------------------------------------
create table public.tenant_invites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  property_id uuid not null references public.properties (id) on delete cascade,
  phone text,                                   -- who it was sent to
  name text,
  created_by uuid not null default auth.uid() references public.profiles (id),
  expires_at timestamptz not null default now() + interval '7 days',
  used_by uuid references public.profiles (id),
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.tenant_invites enable row level security;
grant select, insert on public.tenant_invites to authenticated;
create policy invites_select on public.tenant_invites for select to authenticated
  using (public.is_staff() or public.manages_property(property_id) or used_by = auth.uid());
create policy invites_insert on public.tenant_invites for insert to authenticated
  with check (created_by = auth.uid() and (public.is_staff() or public.manages_property(property_id)));

create or replace function public.accept_invite(p_code text) returns public.applications
language plpgsql security definer set search_path = '' as $$
declare
  inv public.tenant_invites;
  app public.applications;
begin
  if public.app_role() is distinct from 'tenant' then
    raise exception 'Open the invite in the tenant app' using errcode = '42501';
  end if;
  select * into inv from public.tenant_invites where code = upper(btrim(p_code)) for update;
  if inv.id is null or inv.expires_at < now() or (inv.used_by is not null and inv.used_by <> auth.uid()) then
    raise exception 'This invite code is not valid. Ask your manager for a new one.' using errcode = 'P0002';
  end if;
  update public.tenant_invites set used_by = auth.uid(), used_at = coalesce(used_at, now()) where id = inv.id;

  select * into app from public.applications
   where property_id = inv.property_id and applicant_id = auth.uid() and status not in ('rejected', 'withdrawn');
  if app.id is null then
    insert into public.applications (property_id, applicant_id) values (inv.property_id, auth.uid())
    returning * into app;
  end if;
  return app;
end $$;

-- Applicants fill in their own details while the application is open.
alter table public.applications
  add column employer text,
  add column monthly_income_inr numeric(12, 2),
  add column current_address text,
  add column submitted_at timestamptz;

create policy applications_applicant_update on public.applications for update to authenticated
  using (applicant_id = auth.uid() and status in ('applied', 'screening'))
  with check (applicant_id = auth.uid());

create or replace function public.guard_application() returns trigger
language plpgsql as $$
begin
  if public.is_trusted() or public.is_staff() or current_setting('app.application_rpc', true) = 'on' then
    return new;
  end if;
  if new.status is distinct from old.status or new.property_id is distinct from old.property_id
     or new.applicant_id is distinct from old.applicant_id then
    raise exception 'Only the office moves an application along' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_application before update on public.applications
  for each row execute function public.guard_application();

-- Applicants and the office see the applicant's ID documents.
create policy documents_applicant_select on public.documents for select to authenticated using (
  profile_id is not null and exists (
    select 1 from public.applications a
     where a.applicant_id = documents.profile_id
       and (public.manages_property(a.property_id)))
);

-- Owners see the shortlisted applicant's name and occupation, not their
-- contact details or documents.
create view public.shortlist with (security_invoker = false) as
  select a.id as application_id, a.property_id, a.status, a.rent_offered_inr, a.move_in_on,
         a.occupation, a.employer, a.household_size, a.notes,
         p.full_name as applicant_name,
         (select s.summary from public.screenings s where s.application_id = a.id and s.kind = 'id_check') as id_check,
         (select s.status from public.screenings s where s.application_id = a.id and s.kind = 'background_check') as background_status,
         (select s.summary from public.screenings s where s.application_id = a.id and s.kind = 'background_check') as background_summary
    from public.applications a
    join public.profiles p on p.id = a.applicant_id
   where a.status in ('shortlisted', 'approved', 'rejected')
     and public.id_check_passed(a.id)
     and (public.owns_property(a.property_id) or public.is_staff());
grant select on public.shortlist to authenticated;

-- Office shortlists an applicant for the owner; the owner hears about it.
create or replace function public.shortlist_application(p_application uuid) returns public.applications
language plpgsql security definer set search_path = '' as $$
declare
  app public.applications;
  prop public.properties;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office can shortlist' using errcode = '42501';
  end if;
  select * into app from public.applications where id = p_application for update;
  if app.id is null then raise exception 'Application not found' using errcode = 'P0002'; end if;
  if not public.id_check_passed(app.id) then
    raise exception 'The applicant''s ID check has not passed' using errcode = '23514';
  end if;
  update public.applications set status = 'shortlisted' where id = app.id returning * into app;
  select * into prop from public.properties where id = app.property_id;
  perform public.notify(prop.owner_id, prop.id, 'tenant_shortlisted', 'A tenant to approve',
    'Screening results are ready for ' || coalesce(prop.title, prop.address_line) || '.', '/shortlist/' || prop.id);
  return app;
end $$;

-- ---------------------------------------------------------------------------
-- O3 and T2: agreements and signatures
-- ---------------------------------------------------------------------------
alter table public.tenancies
  add column stamp_duty_inr numeric(12, 2),
  add column stamp_paid_at timestamptz,
  add column agreement_document_id uuid references public.documents (id);

alter table public.properties
  add column management_signed_at timestamptz;

create type public.signature_status as enum ('pending', 'sent', 'signed', 'declined', 'cancelled');
create type public.signature_method as enum ('aadhaar_esign', 'esign', 'paper');

create table public.signatures (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  signer_id uuid not null references public.profiles (id),
  status public.signature_status not null default 'pending',
  method public.signature_method,
  provider text,                                -- 'leegality'
  provider_ref text,
  sign_url text,                                -- the provider's signing link
  signed_at timestamptz,
  recorded_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (document_id, signer_id)
);
alter table public.signatures enable row level security;
grant select on public.signatures to authenticated;
create policy signatures_select on public.signatures for select to authenticated using (
  signer_id = auth.uid() or public.is_staff()
  or exists (select 1 from public.documents d where d.id = signatures.document_id
             and d.property_id is not null and public.owns_property(d.property_id))
);

-- Office asks people to sign a document (an agreement it has uploaded).
create or replace function public.request_signatures(p_document uuid, p_signers uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office can request signatures' using errcode = '42501';
  end if;
  insert into public.signatures (document_id, signer_id)
  select p_document, s from unnest(p_signers) s
  on conflict (document_id, signer_id) do nothing;
  get diagnostics n = row_count;
  perform public.notify(s, d.property_id, 'sign_request', 'Please sign: ' || coalesce(d.title, replace(d.kind::text, '_', ' ')),
                        'Open the app to read and sign.', '/sign/' || d.id)
    from unnest(p_signers) s, public.documents d where d.id = p_document;
  return n;
end $$;

-- The e-sign webhook (backend) or the office (paper) records a signature.
create or replace function public.record_signature(
  p_document uuid, p_signer uuid, p_method public.signature_method, p_provider_ref text default null
) returns public.signatures
language plpgsql security definer set search_path = '' as $$
declare
  sig public.signatures;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Signatures are recorded by the e-sign service or the office' using errcode = '42501';
  end if;
  update public.signatures
     set status = 'signed', method = p_method, provider_ref = coalesce(p_provider_ref, provider_ref),
         signed_at = now(), recorded_by = auth.uid()
   where document_id = p_document and signer_id = p_signer
  returning * into sig;
  if sig.id is null then
    raise exception 'No signature was requested from this person' using errcode = 'P0002';
  end if;
  return sig;
end $$;

-- When everyone has signed, stamp the agreement on its tenancy or property.
create or replace function public.on_signature() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
begin
  if new.status <> 'signed' then return null; end if;
  if exists (select 1 from public.signatures where document_id = new.document_id and status <> 'signed') then
    return null;
  end if;
  select * into d from public.documents where id = new.document_id;
  if d.kind = 'rent_agreement' and d.tenancy_id is not null then
    update public.tenancies
       set agreement_signed_at = coalesce(agreement_signed_at, now()),
           agreement_document_id = d.id,
           status = case when status = 'draft' then 'signed'::public.tenancy_status else status end
     where id = d.tenancy_id;
  elsif d.kind = 'management_agreement' and d.property_id is not null then
    update public.properties set management_signed_at = coalesce(management_signed_at, now()) where id = d.property_id;
  end if;
  return null;
end $$;

create trigger on_signature after update of status on public.signatures
  for each row execute function public.on_signature();

-- Office turns the owner-approved application into a draft tenancy.
create or replace function public.create_tenancy(
  p_application uuid, p_rent numeric, p_deposit numeric, p_start date, p_months integer default 11
) returns public.tenancies
language plpgsql security definer set search_path = '' as $$
declare
  app public.applications;
  t public.tenancies;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office can create a tenancy' using errcode = '42501';
  end if;
  select * into app from public.applications where id = p_application;
  if app.status is distinct from 'approved' then
    raise exception 'The owner has not approved this tenant' using errcode = '23514';
  end if;
  insert into public.tenancies (property_id, tenant_id, application_id, rent_inr, deposit_inr, start_on, end_on)
  values (app.property_id, app.applicant_id, app.id, p_rent, p_deposit, p_start,
          (p_start + make_interval(months => p_months) - interval '1 day')::date)
  returning * into t;
  return t;
end $$;

-- ---------------------------------------------------------------------------
-- A4: compliance tracker. One row per current tenancy with what is missing.
-- ---------------------------------------------------------------------------
create view public.compliance with (security_invoker = true) as
  select t.id as tenancy_id, t.property_id, t.tenant_id, t.status, t.start_on, t.end_on,
         t.agreement_signed_at, t.stamp_paid_at, t.police_registered_at, t.keys_handed_over_at,
         (t.end_on - interval '60 days')::date as renewal_reminder_on,
         t.end_on - current_date as days_left,
         array_remove(array[
           case when t.agreement_signed_at is null then 'agreement' end,
           case when t.stamp_paid_at is null then 'stamp_duty' end,
           case when t.police_registered_at is null then 'police_registration' end,
           case when t.end_on - current_date <= 60 then 'renewal' end
         ], null) as missing
    from public.tenancies t
   where t.status in ('draft', 'signed', 'active', 'notice');
grant select on public.compliance to authenticated;

grant execute on all functions in schema public to authenticated;
revoke execute on function public.notify(uuid, uuid, text, text, text, text) from public, anon, authenticated;

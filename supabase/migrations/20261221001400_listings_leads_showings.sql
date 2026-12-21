-- Should features: listings and leads (A5) and the showings log (F6).
-- A home is listed on portals; enquiries become leads; the manager shows the
-- home and records how it went; an interested lead gets a tenant invite.

create type public.lead_status as enum ('new', 'showing_booked', 'shown', 'invited', 'lost');

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  portal text not null,                         -- NoBroker, MagicBricks, 99acres, Housing, OLX, society board
  url text,
  rent_asked_inr numeric(12, 2),
  listed_on date not null default current_date,
  closed_on date,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);
create index on public.listings (property_id);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  listing_id uuid references public.listings (id) on delete set null,
  name text not null,
  phone text not null,
  source text,                                  -- the portal, or 'referral', 'walk-in'
  status public.lead_status not null default 'new',
  notes text,
  invite_id uuid references public.tenant_invites (id),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.leads (property_id, status);
create trigger touch_leads before update on public.leads for each row execute function public.touch_updated_at();

alter table public.jobs add column lead_id uuid references public.leads (id) on delete set null;
alter table public.jobs add column outcome text;     -- showings: 'interested', 'not_interested', 'no_show'

alter table public.listings enable row level security;
alter table public.leads enable row level security;
grant select, insert, update, delete on public.listings, public.leads to authenticated;

-- Owners see where their home is listed; leads (names, phones) stay with us.
create policy listings_select on public.listings for select to authenticated
  using (public.is_staff() or public.manages_property(property_id) or public.owns_property(property_id));
create policy listings_write on public.listings for all to authenticated
  using (public.is_staff() or public.manages_property(property_id))
  with check (public.is_staff() or public.manages_property(property_id));
create policy leads_all on public.leads for all to authenticated
  using (public.is_staff() or public.manages_property(property_id))
  with check (public.is_staff() or public.manages_property(property_id));

-- Book a showing for a lead with the home's manager.
create or replace function public.book_showing(p_lead uuid, p_at timestamptz) returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare
  l public.leads;
  p public.properties;
  j public.jobs;
begin
  select * into l from public.leads where id = p_lead for update;
  if l.id is null then raise exception 'No such lead' using errcode = 'P0002'; end if;
  if not (public.is_staff() or public.manages_property(l.property_id)) then
    raise exception 'Only the office or the manager can book showings' using errcode = '42501';
  end if;
  select * into p from public.properties where id = l.property_id;
  -- The lead's name and phone stay on the lead: owners can read jobs, not leads.
  insert into public.jobs (property_id, type, assignee_id, due_on, scheduled_at, lead_id)
  values (l.property_id, 'showing', p.manager_id, (p_at at time zone 'Asia/Kolkata')::date, p_at, l.id)
  returning * into j;
  update public.leads set status = 'showing_booked' where id = l.id;
  if p.manager_id is distinct from auth.uid() then
    perform public.notify(p.manager_id, p.id, 'showing_booked', 'Showing booked',
      l.name || ' at ' || to_char(p_at at time zone 'Asia/Kolkata', 'FMDD Mon, HH12:MI AM'), '/showing/' || j.id);
  end if;
  return j;
end $$;

-- When a showing is done, the lead moves on with it.
create or replace function public.on_showing_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.type = 'showing' and new.status = 'done' and old.status <> 'done' and new.lead_id is not null then
    update public.leads
       set status = case when new.outcome = 'interested' then 'shown'::public.lead_status
                         when new.outcome in ('not_interested', 'no_show') then 'lost'::public.lead_status
                         else 'shown'::public.lead_status end,
           notes = concat_ws(E'\n', notes, nullif(new.notes, ''))
     where id = new.lead_id and status in ('new', 'showing_booked');
  end if;
  return null;
end $$;
create trigger on_showing_done after update on public.jobs
  for each row execute function public.on_showing_done();

-- Invite an interested lead to apply (they get the code by SMS or WhatsApp).
create or replace function public.invite_lead(p_lead uuid) returns public.tenant_invites
language plpgsql security definer set search_path = '' as $$
declare
  l public.leads;
  inv public.tenant_invites;
begin
  select * into l from public.leads where id = p_lead for update;
  if l.id is null then raise exception 'No such lead' using errcode = 'P0002'; end if;
  if not (public.is_staff() or public.manages_property(l.property_id)) then
    raise exception 'Only the office or the manager can invite a lead' using errcode = '42501';
  end if;
  if l.invite_id is not null then
    select * into inv from public.tenant_invites where id = l.invite_id;
    return inv;
  end if;
  insert into public.tenant_invites (property_id, phone, name, created_by)
  values (l.property_id, l.phone, l.name, auth.uid()) returning * into inv;
  update public.leads set status = 'invited', invite_id = inv.id where id = l.id;
  return inv;
end $$;

-- Office view: the funnel per listed home.
create view public.lead_funnel with (security_invoker = true) as
  select p.id as property_id, p.title, p.address_line, p.status, p.listed_at,
         (select count(*) from public.listings li where li.property_id = p.id and li.closed_on is null) as live_listings,
         count(l.*) as leads,
         count(l.*) filter (where l.status in ('showing_booked', 'shown', 'invited')) as showings,
         count(l.*) filter (where l.status = 'invited') as invited
    from public.properties p left join public.leads l on l.property_id = p.id
   where p.status in ('vacant', 'listed')
   group by p.id;
grant select on public.lead_funnel to authenticated;

-- Field managers record the outcome of their showing.
create or replace function public.guard_job_fields() returns trigger
language plpgsql as $$
declare
  field_editable text[] := array['status', 'scheduled_at', 'started_at', 'completed_at', 'notes', 'vendor_id', 'outcome', 'updated_at'];
begin
  if public.is_trusted() or public.is_staff() then return new; end if;
  if (to_jsonb(new) - field_editable) is distinct from (to_jsonb(old) - field_editable) then
    raise exception 'Ask the office to change the job''s home, type, date or assignee' using errcode = '42501';
  end if;
  return new;
end $$;

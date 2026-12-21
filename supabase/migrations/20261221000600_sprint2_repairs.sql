-- Sprint 2: repair approvals. Adds the notification outbox that tells each
-- person when something needs them, and the repair's 'quoting' step.
-- A backend worker (edge function) sends outbox rows by push or WhatsApp
-- once those services are set up; until then the apps read the outbox as
-- an in-app inbox.

create type public.notification_channel as enum ('push', 'whatsapp', 'sms', 'email');

create table public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  token text not null unique,                  -- Expo push token
  platform text,                               -- 'ios' | 'android' | 'web'
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  kind text not null,                          -- 'quote_sent', 'quote_decided', 'repair_reported', ...
  title text not null,
  body text not null,
  link text,                                   -- in-app route, e.g. '/quote/<id>'
  read_at timestamptz,
  sent_at timestamptz,                         -- set by the sending worker
  channel public.notification_channel,
  created_at timestamptz not null default now()
);
create index on public.notifications (recipient_id, created_at desc);
create index on public.notifications (sent_at) where sent_at is null;

alter table public.push_tokens enable row level security;
alter table public.notifications enable row level security;
grant select, insert, update, delete on public.push_tokens, public.notifications to authenticated;

create policy push_tokens_own on public.push_tokens for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());

create policy notifications_own on public.notifications for select to authenticated
  using (recipient_id = auth.uid());
-- People can only mark their own notifications as read.
create policy notifications_mark_read on public.notifications for update to authenticated
  using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());

create or replace function public.guard_notification() returns trigger
language plpgsql as $$
begin
  if public.is_trusted() then return new; end if;
  if (new.recipient_id, new.kind, new.title, new.body, new.link, new.sent_at, new.channel)
     is distinct from (old.recipient_id, old.kind, old.title, old.body, old.link, old.sent_at, old.channel) then
    raise exception 'Only read_at can be changed' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger guard_notification before update on public.notifications
  for each row execute function public.guard_notification();

-- Queues a notification. Used by the triggers below.
create or replace function public.notify(
  p_recipient uuid, p_property uuid, p_kind text, p_title text, p_body text, p_link text
) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (recipient_id, property_id, kind, title, body, link)
  select p_recipient, p_property, p_kind, p_title, p_body, p_link
   where p_recipient is not null
$$;
revoke execute on function public.notify(uuid, uuid, text, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Who hears about what
-- ---------------------------------------------------------------------------

-- A new repair: the property's manager.
create or replace function public.on_repair_reported() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  prop public.properties;
begin
  select * into prop from public.properties where id = new.property_id;
  if prop.manager_id is distinct from new.reported_by then
    perform public.notify(prop.manager_id, prop.id, 'repair_reported',
      case when new.urgent then 'Urgent repair: ' else 'New repair: ' end || new.category,
      left(new.description, 140), '/repair/' || new.id);
  end if;
  return null;
end $$;

create trigger on_repair_reported after insert on public.repair_requests
  for each row execute function public.on_repair_reported();

-- A draft quote moves the repair to 'quoting'.
create or replace function public.on_quote_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.repair_requests set status = 'quoting'
   where id = new.repair_request_id and status = 'reported';
  return null;
end $$;

create trigger on_quote_created after insert on public.quotes
  for each row execute function public.on_quote_created();

-- Quote sent: the owner. Owner decided: the manager and whoever wrote it.
create or replace function public.on_quote_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  prop public.properties;
  rr public.repair_requests;
  amount text;
begin
  if new.status is not distinct from old.status then return null; end if;
  select * into prop from public.properties where id = new.property_id;
  select * into rr from public.repair_requests where id = new.repair_request_id;
  amount := '₹' || to_char(new.total_inr, 'FM99,99,99,990');

  if new.status = 'sent' then
    perform public.notify(prop.owner_id, prop.id, 'quote_sent',
      'Repair quote to approve: ' || amount,
      rr.category || ' at ' || coalesce(prop.title, prop.address_line) || ': ' || left(rr.description, 100),
      '/quote/' || new.id);
  elsif new.status in ('approved', 'declined', 'question') then
    perform public.notify(r, prop.id, 'quote_decided',
      case new.status when 'approved' then 'Quote approved: '
                      when 'declined' then 'Quote declined: '
                      else 'Owner has a question: ' end || amount,
      coalesce((select note from public.approvals where subject_type = 'quote' and subject_id = new.id
                 order by decided_at desc limit 1), rr.category),
      '/quote/' || new.id)
      from unnest(array(select distinct x from unnest(array[prop.manager_id, new.created_by]) x
                         where x is not null)) r;
  end if;
  return null;
end $$;

create trigger on_quote_status after update of status on public.quotes
  for each row execute function public.on_quote_status();

-- Repair finished: the owner and whoever reported it.
create or replace function public.on_repair_done() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  prop public.properties;
begin
  if new.status = 'done' and old.status is distinct from 'done' then
    select * into prop from public.properties where id = new.property_id;
    perform public.notify(prop.owner_id, prop.id, 'repair_done', 'Repair finished: ' || new.category,
      'Before and after photos are in the app.', '/repair/' || new.id);
    if new.reported_by <> prop.owner_id then
      perform public.notify(new.reported_by, prop.id, 'repair_done', 'Repair finished: ' || new.category,
        'Let us know if anything is still wrong.', '/repair/' || new.id);
    end if;
  end if;
  return null;
end $$;

create trigger on_repair_done after update of status on public.repair_requests
  for each row execute function public.on_repair_done();

-- Owners see the vendor named on their quotes (name and trade only).
create view public.quote_vendors with (security_invoker = false) as
  select q.id as quote_id, v.name, v.trade
    from public.quotes q
    join public.vendors v on v.id = q.vendor_id
   where public.is_staff() or public.manages_property(q.property_id)
      or (public.owns_property(q.property_id) and q.status <> 'draft');

grant select on public.quote_vendors to authenticated;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.notify(uuid, uuid, text, text, text, text) from public, anon, authenticated;

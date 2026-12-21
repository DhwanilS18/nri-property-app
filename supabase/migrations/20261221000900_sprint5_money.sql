-- Sprint 5: rent reminders and proof (T4), invoices (A6), the monthly
-- statement (O9) and the document vault (O11).
--
-- Rent goes straight from the tenant to the owner. We never hold money: we
-- remind, collect proof, let the office confirm it, and report it.
-- Our fees (plus 18% GST): 9% of rent while a tenant is in, a fixed Home Care
-- fee for empty homes, and 10% of each approved repair bill.

alter table public.properties
  add column home_care_fee_inr numeric(12, 2) not null default 1999;

alter table public.rent_records
  add column reminded_at timestamptz,
  add column late_notified_at timestamptz,
  add column confirmed_by uuid references public.profiles (id);

alter table public.invoices
  add column period date,                                  -- first day of the month billed
  add column source_quote_id uuid references public.quotes (id);
create unique index invoices_one_monthly_fee
  on public.invoices (property_id, kind, period)
  where kind in ('management_fee', 'home_care_fee') and status <> 'void';
create unique index invoices_one_per_quote
  on public.invoices (source_quote_id) where status <> 'void';

create sequence public.invoice_number_seq;

-- Owners see an invoice once it is issued, never a draft.
drop policy invoices_select on public.invoices;
create policy invoices_select on public.invoices for select to authenticated
  using (public.is_staff() or (owner_id = auth.uid() and status <> 'draft'));

-- ---------------------------------------------------------------------------
-- T4: tenants add proof (and the TDS they deducted); the office confirms.
-- ---------------------------------------------------------------------------
create or replace function public.guard_rent_record() returns trigger
language plpgsql as $$
begin
  if public.is_trusted() or public.is_staff() then
    if new.status = 'confirmed' and old.status is distinct from 'confirmed' then
      new.paid_on := coalesce(new.paid_on, current_date);
      new.confirmed_by := coalesce(new.confirmed_by, auth.uid());
    end if;
    return new;
  end if;
  if old.status = 'confirmed'
     or new.tenancy_id is distinct from old.tenancy_id or new.period is distinct from old.period
     or new.due_on is distinct from old.due_on or new.amount_inr is distinct from old.amount_inr
     or new.reminded_at is distinct from old.reminded_at
     or new.late_notified_at is distinct from old.late_notified_at
     or new.confirmed_by is distinct from old.confirmed_by
     or new.status not in ('due', 'late', 'proof_uploaded') then
    raise exception 'Tenants can only add proof of payment' using errcode = '42501';
  end if;
  if new.tds_inr < 0 or new.tds_inr > new.amount_inr then
    raise exception 'TDS must be between zero and the rent' using errcode = '23514';
  end if;
  if new.proof_document_id is not null or new.payment_ref is not null then
    new.status := 'proof_uploaded';
    new.paid_on := coalesce(new.paid_on, current_date);
  end if;
  return new;
end $$;

-- Field managers follow up on late rent, so they can read it (not change it).
create policy rent_manager_select on public.rent_records for select to authenticated using (
  exists (select 1 from public.tenancies t where t.id = rent_records.tenancy_id
          and public.manages_property(t.property_id))
);

create or replace function public.money(p numeric) returns text
language sql immutable set search_path = '' as $$
  select '₹' || trim(to_char(p, 'FM999,999,999,990'))
$$;

create or replace function public.on_rent_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  t public.tenancies;
  p public.properties;
  month text := to_char(new.period, 'FMMonth YYYY');
begin
  if new.status is not distinct from old.status then return null; end if;
  select * into t from public.tenancies where id = new.tenancy_id;
  select * into p from public.properties where id = t.property_id;
  if new.status = 'proof_uploaded' then
    perform public.notify(p.manager_id, p.id, 'rent_proof',
      'Rent proof for ' || month, 'The office will check it against the owner''s bank statement.', '/rent');
  elsif new.status = 'confirmed' then
    perform public.notify(p.owner_id, p.id, 'rent_confirmed',
      'Rent received for ' || month,
      public.money(new.amount_inr - new.tds_inr) || ' paid on ' || to_char(new.paid_on, 'DD Mon')
        || case when new.tds_inr > 0 then ', with ' || public.money(new.tds_inr) || ' TDS deducted' else '' end || '.',
      '/statement/' || p.id || '?month=' || to_char(new.period, 'YYYY-MM'));
    perform public.notify(t.tenant_id, p.id, 'rent_confirmed',
      'Rent confirmed for ' || month, 'Thank you. Your payment is recorded.', '/rent');
  end if;
  return null;
end $$;

create trigger on_rent_status after update on public.rent_records
  for each row execute function public.on_rent_status();

-- Daily: create this month's rent, remind three days before, flag late rent.
create or replace function public.run_rent_cycle(p_today date default current_date)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  month date := date_trunc('month', p_today)::date;
  made integer;
  reminded integer := 0;
  flagged integer := 0;
  r record;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office or the backend can run the rent cycle' using errcode = '42501';
  end if;

  insert into public.rent_records (tenancy_id, period, due_on, amount_inr)
  select t.id, month, month + (t.rent_due_day - 1), t.rent_inr
    from public.tenancies t
   where t.status in ('active', 'notice')
     and date_trunc('month', t.start_on) <= month and t.end_on >= month
  on conflict (tenancy_id, period) do nothing;
  get diagnostics made = row_count;

  for r in
    select rr.id, rr.due_on, rr.amount_inr, rr.period, t.tenant_id, t.property_id
      from public.rent_records rr join public.tenancies t on t.id = rr.tenancy_id
     where rr.status = 'due' and rr.reminded_at is null and rr.due_on - p_today between 0 and 3
  loop
    perform public.notify(r.tenant_id, r.property_id, 'rent_reminder',
      'Rent due ' || to_char(r.due_on, 'FMDD Mon'),
      public.money(r.amount_inr) || ' to the owner''s account. Upload the receipt or UPI reference once paid.',
      '/rent');
    update public.rent_records set reminded_at = now() where id = r.id;
    reminded := reminded + 1;
  end loop;

  for r in
    select rr.id, rr.due_on, rr.amount_inr, rr.period, t.tenant_id, p.owner_id, p.manager_id, p.id as property_id
      from public.rent_records rr
      join public.tenancies t on t.id = rr.tenancy_id
      join public.properties p on p.id = t.property_id
     where rr.status = 'due' and rr.due_on < p_today
  loop
    update public.rent_records set status = 'late', late_notified_at = now() where id = r.id;
    perform public.notify(r.tenant_id, r.property_id, 'rent_late',
      'Rent is overdue', 'Rent of ' || public.money(r.amount_inr) || ' was due on '
        || to_char(r.due_on, 'FMDD Mon') || '. Please pay and upload the receipt.', '/rent');
    perform public.notify(r.manager_id, r.property_id, 'rent_late',
      'Rent is overdue', 'Due ' || to_char(r.due_on, 'FMDD Mon') || '. Call the tenant today.', '/rent');
    perform public.notify(r.owner_id, r.property_id, 'rent_late',
      'Rent for ' || to_char(r.period, 'FMMonth') || ' is late',
      'Your manager is following up with the tenant.', '/property/' || r.property_id);
    flagged := flagged + 1;
  end loop;

  return jsonb_build_object('created', made, 'reminded', reminded, 'late', flagged);
end $$;

-- ---------------------------------------------------------------------------
-- A6: GST invoices for our fees. Drafts are made automatically or by the
-- office; issuing gives them a number and freezes them.
-- ---------------------------------------------------------------------------
create or replace function public.guard_invoice() returns trigger
language plpgsql as $$
declare
  issuing boolean := coalesce(current_setting('app.invoice_rpc', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    select owner_id into new.owner_id from public.properties where id = new.property_id;
    if not issuing then
      new.status := 'draft'; new.number := null; new.issued_on := null; new.paid_on := null;
    end if;
    new.gst_inr := round(new.amount_inr * 0.18, 2);
    return new;
  end if;

  if old.status = 'draft' then
    if new.status = 'issued' and not issuing then
      raise exception 'Use issue_invoice to issue an invoice' using errcode = '42501';
    end if;
    if new.status = 'paid' then
      raise exception 'Issue the invoice before marking it paid' using errcode = '23514';
    end if;
    if new.number is distinct from old.number and not issuing then
      raise exception 'Invoice numbers are given when the invoice is issued' using errcode = '42501';
    end if;
    new.owner_id := old.owner_id;
    new.property_id := old.property_id;
    new.gst_inr := round(new.amount_inr * 0.18, 2);
    return new;
  end if;

  if new.amount_inr is distinct from old.amount_inr or new.gst_inr is distinct from old.gst_inr
     or new.kind is distinct from old.kind or new.description is distinct from old.description
     or new.number is distinct from old.number or new.issued_on is distinct from old.issued_on
     or new.owner_id is distinct from old.owner_id or new.property_id is distinct from old.property_id
     or new.period is distinct from old.period then
    raise exception 'An issued invoice cannot be changed; void it and issue a new one' using errcode = '42501';
  end if;
  if old.status in ('paid', 'void') and new.status is distinct from old.status then
    raise exception 'This invoice is already %', old.status using errcode = '23514';
  end if;
  if new.status = 'paid' then new.paid_on := coalesce(new.paid_on, current_date); end if;
  return new;
end $$;

create trigger guard_invoice before insert or update on public.invoices
  for each row execute function public.guard_invoice();

create or replace function public.issue_invoice(p_invoice uuid) returns public.invoices
language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office can issue invoices' using errcode = '42501';
  end if;
  select * into inv from public.invoices where id = p_invoice for update;
  if inv.id is null then raise exception 'No such invoice' using errcode = 'P0002'; end if;
  if inv.status <> 'draft' then raise exception 'This invoice is already issued' using errcode = '23514'; end if;

  perform set_config('app.invoice_rpc', 'on', true);
  update public.invoices
     set status = 'issued', issued_on = current_date,
         number = 'INV-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('public.invoice_number_seq')::text, 5, '0')
   where id = p_invoice
  returning * into inv;
  perform set_config('app.invoice_rpc', 'off', true);

  perform public.notify(inv.owner_id, inv.property_id, 'invoice_issued',
    'Invoice ' || inv.number, coalesce(inv.description, 'Our fee') || ': '
      || public.money(inv.amount_inr + inv.gst_inr) || ' including GST.', '/invoices');
  return inv;
end $$;

-- Draft last month's fees for every home. Safe to run more than once.
create or replace function public.generate_fee_invoices(
  p_month date default (date_trunc('month', current_date) - interval '1 month')::date
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  month date := date_trunc('month', p_month)::date;
  month_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  label text := to_char(p_month, 'FMMonth YYYY');
  made integer := 0;
  n integer;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office or the backend can make invoices' using errcode = '42501';
  end if;

  -- 9% of rent while a tenant is in (no fee until a tenant moves in).
  insert into public.invoices (property_id, owner_id, kind, description, amount_inr, period)
  select distinct on (p.id) p.id, p.owner_id, 'management_fee', 'Management fee, ' || label,
         round(t.rent_inr * 0.09, 2), month
    from public.properties p
    join public.tenancies t on t.property_id = p.id
   where p.plan = 'rent_and_manage' and t.status in ('active', 'notice', 'ended')
     and t.start_on <= month_end and t.end_on >= month and t.keys_handed_over_at is not null
   order by p.id, t.start_on desc
  on conflict do nothing;
  get diagnostics n = row_count; made := made + n;

  -- Home Care for empty homes.
  insert into public.invoices (property_id, owner_id, kind, description, amount_inr, period)
  select p.id, p.owner_id, 'home_care_fee', 'Home Care, ' || label, p.home_care_fee_inr, month
    from public.properties p
   where p.plan = 'home_care' and p.status not in ('onboarding', 'offboarded')
  on conflict do nothing;
  get diagnostics n = row_count; made := made + n;

  -- 10% of each repair bill the owner approved that month.
  insert into public.invoices (property_id, owner_id, kind, description, amount_inr, period, source_quote_id)
  select q.property_id, p.owner_id, 'repair_coordination',
         'Repair coordination (10% of ' || public.money(q.total_inr) || ')', round(q.total_inr * 0.10, 2), month, q.id
    from public.quotes q
    join public.properties p on p.id = q.property_id
    join public.approvals a on a.subject_type = 'quote' and a.subject_id = q.id and a.decision = 'approved'
   where q.status = 'approved' and a.decided_at::date between month and month_end
  on conflict do nothing;
  get diagnostics n = row_count; made := made + n;

  return made;
end $$;

-- ---------------------------------------------------------------------------
-- O9: the owner's monthly statement. Runs as the caller, so it shows only
-- what they may see. Money in is positive; money out is negative.
-- ---------------------------------------------------------------------------
create or replace function public.monthly_statement(p_property uuid, p_month date)
returns table (on_date date, kind text, description text, amount_inr numeric, status text)
language sql stable security invoker set search_path = '' as $$
  with m as (select date_trunc('month', p_month)::date as start,
                    (date_trunc('month', p_month) + interval '1 month - 1 day')::date as finish)
  select coalesce(rr.paid_on, rr.due_on), 'rent', 'Rent for ' || to_char(rr.period, 'FMMonth YYYY'),
         rr.amount_inr, rr.status::text
    from public.rent_records rr join public.tenancies t on t.id = rr.tenancy_id, m
   where t.property_id = p_property and rr.period = m.start
  union all
  select coalesce(rr.paid_on, rr.due_on), 'tds', 'TDS deducted by the tenant (claim it in your tax return)',
         -rr.tds_inr, rr.status::text
    from public.rent_records rr join public.tenancies t on t.id = rr.tenancy_id, m
   where t.property_id = p_property and rr.period = m.start and rr.tds_inr > 0
  union all
  select a.decided_at::date, 'repair', coalesce(rq.category, 'Repair') || ' (approved quote)', -q.total_inr, q.status::text
    from public.quotes q
    join public.approvals a on a.subject_type = 'quote' and a.subject_id = q.id and a.decision = 'approved'
    left join public.repair_requests rq on rq.id = q.repair_request_id, m
   where q.property_id = p_property and a.decided_at::date between m.start and m.finish
  union all
  select i.issued_on, 'fee', coalesce(i.description, 'Our fee') || ' + GST (' || i.number || ')',
         -(i.amount_inr + i.gst_inr), i.status::text
    from public.invoices i, m
   where i.property_id = p_property and i.status in ('issued', 'paid') and i.issued_on between m.start and m.finish
  order by 1, 2
$$;

-- ---------------------------------------------------------------------------
-- O11: the document vault. Owners already read their property's documents;
-- they can also add their own tax papers and property papers.
-- ---------------------------------------------------------------------------
create view public.vault with (security_invoker = true) as
  select d.id, d.property_id, coalesce(d.property_id, t.property_id) as home_id, d.tenancy_id,
         d.kind, coalesce(d.title, initcap(replace(d.kind::text, '_', ' '))) as title,
         d.storage_path, d.created_at
    from public.documents d left join public.tenancies t on t.id = d.tenancy_id
   where d.kind <> 'id_proof' and d.kind <> 'pan';
grant select on public.vault to authenticated;

-- Office list of rent this month and anything still open.
create view public.rent_board with (security_invoker = true) as
  select rr.*, t.property_id, t.tenant_id, p.address_line, p.manager_id,
         tp.full_name as tenant_name, d.storage_path as proof_path
    from public.rent_records rr
    join public.tenancies t on t.id = rr.tenancy_id
    join public.properties p on p.id = t.property_id
    left join public.profiles tp on tp.id = t.tenant_id
    left join public.documents d on d.id = rr.proof_document_id;
grant select on public.rent_board to authenticated;

-- Schedules where pg_cron exists: rent at 09:00 IST daily, fees on the 1st.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('rent-cycle', '30 3 * * *', 'select public.run_rent_cycle()');
    perform cron.schedule('fee-invoices', '30 4 1 * *', 'select public.generate_fee_invoices()');
  end if;
end $$;

-- The ten KPIs from the revenue plan, for the office dashboard.

-- Dates the KPIs need that the status alone does not keep.
alter table public.properties
  add column listed_at timestamptz,
  add column offboarded_at timestamptz;

create or replace function public.stamp_property_status() returns trigger
language plpgsql as $$
begin
  if new.status = 'listed' and old.status is distinct from 'listed' then new.listed_at := now(); end if;
  if new.status = 'offboarded' and old.status is distinct from 'offboarded' then new.offboarded_at := now(); end if;
  return new;
end $$;
create trigger stamp_property_status before update of status on public.properties
  for each row execute function public.stamp_property_status();

-- Owner rating: after each report or job, the owner rates it 1 to 5.
create table public.ratings (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  rated_by uuid not null default auth.uid() references public.profiles (id),
  stars smallint not null check (stars between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  unique (job_id, rated_by)
);
alter table public.ratings enable row level security;
grant select, insert on public.ratings to authenticated;
create policy ratings_select on public.ratings for select to authenticated
  using (public.is_staff() or rated_by = auth.uid() or public.manages_property(property_id));
create policy ratings_insert on public.ratings for insert to authenticated with check (
  rated_by = auth.uid() and public.owns_property(property_id)
  and exists (select 1 from public.jobs j where j.id = ratings.job_id and j.property_id = ratings.property_id and j.status = 'done')
);

-- One month of KPIs, with each target. Office and admin only.
create or replace function public.kpis(p_month date default current_date)
returns table (key text, label text, value numeric, unit text, target text, on_target boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  m date := date_trunc('month', p_month)::date;
  m_end timestamptz := date_trunc('month', p_month) + interval '1 month';
  q date := date_trunc('quarter', p_month)::date;
  homes numeric; rented_plan numeric; rented numeric; let_days numeric;
  quotes_sent numeric; quotes_fast numeric; decided numeric; approved numeric;
  insp numeric; insp_on_time numeric; rating numeric; owners_start numeric; owners_left numeric;
  revenue numeric; managers numeric;
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office can see KPIs' using errcode = '42501';
  end if;

  select count(*) into homes from public.properties where status not in ('onboarding', 'offboarded');
  select count(*), count(*) filter (where status = 'rented') into rented_plan, rented
    from public.properties where plan = 'rent_and_manage' and status not in ('onboarding', 'offboarded');
  select avg(t.keys_handed_over_at::date - p.listed_at::date) into let_days
    from public.tenancies t join public.properties p on p.id = t.property_id
   where t.keys_handed_over_at >= m - interval '2 months' and t.keys_handed_over_at < m_end
     and p.listed_at is not null and p.listed_at <= t.keys_handed_over_at;
  select count(*), count(*) filter (where q2.sent_at - r.created_at <= interval '48 hours') into quotes_sent, quotes_fast
    from public.quotes q2 join public.repair_requests r on r.id = q2.repair_request_id
   where q2.sent_at >= m and q2.sent_at < m_end;
  select count(*), count(*) filter (where decision = 'approved') into decided, approved
    from public.approvals
   where subject_type = 'quote' and decision in ('approved', 'declined') and decided_at >= m and decided_at < m_end;
  select count(*), count(*) filter (where completed_at::date <= due_on) into insp, insp_on_time
    from public.jobs
   where status = 'done' and completed_at >= m and completed_at < m_end
     and type in ('onboarding_inspection', 'quarterly_inspection', 'vacant_inspection', 'move_in', 'move_out');
  select avg(stars) into rating from public.ratings where created_at >= m and created_at < m_end;
  select count(distinct owner_id) into owners_start from public.properties
   where created_at < q and (offboarded_at is null or offboarded_at >= q);
  select count(distinct p.owner_id) into owners_left from public.properties p
   where p.offboarded_at >= q and p.offboarded_at < m_end
     and not exists (select 1 from public.properties o where o.owner_id = p.owner_id and o.status <> 'offboarded');
  select coalesce(sum(amount_inr), 0) into revenue from public.invoices
   where status in ('issued', 'paid') and coalesce(period, issued_on) >= m and coalesce(period, issued_on) < m_end;
  select count(*) into managers from public.profiles where role = 'field';

  return query values
    ('homes', 'Homes under management', homes, 'homes', '220 by month 12', null::boolean),
    ('occupancy', 'Occupancy', round(100 * rented / nullif(rented_plan, 0), 1), '%', '90% or more',
       rented / nullif(rented_plan, 0) >= 0.9),
    ('days_to_let', 'Days to let', round(let_days, 1), 'days', '30 or fewer', let_days <= 30),
    ('quote_time', 'Quotes sent within 48 hours', round(100 * quotes_fast / nullif(quotes_sent, 0), 1), '%', '90% or more',
       quotes_fast / nullif(quotes_sent, 0) >= 0.9),
    ('approval_rate', 'Quote approval rate', round(100 * approved / nullif(decided, 0), 1), '%', '80% or more',
       approved / nullif(decided, 0) >= 0.8),
    ('inspections_on_time', 'Inspections on time', round(100 * insp_on_time / nullif(insp, 0), 1), '%', '95% or more',
       insp_on_time / nullif(insp, 0) >= 0.95),
    ('owner_rating', 'Owner rating', round(rating, 2), 'of 5', '4.5 or better', rating >= 4.5),
    ('owner_churn', 'Owners leaving this quarter', round(100 * owners_left / nullif(owners_start, 0), 1), '%', 'Under 5%',
       coalesce(owners_left / nullif(owners_start, 0) < 0.05, true)),
    ('revenue_per_home', 'Revenue per home', round(revenue / nullif(homes, 0)), '₹ a month', 'About ₹2,100',
       revenue / nullif(homes, 0) >= 2100),
    ('homes_per_manager', 'Homes per field manager', round(homes / nullif(managers, 0), 1), 'homes', 'About 60',
       homes / nullif(managers, 0) between 45 and 70);
end $$;
revoke execute on function public.kpis(date) from public, anon;

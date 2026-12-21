-- Sprint 6: move-in and move-out reports with side-by-side photos and
-- deposit deductions (O8), and chat with the manager (O10).

-- ---------------------------------------------------------------------------
-- O8: tenants see their own finished move-in and move-out reports.
-- ---------------------------------------------------------------------------
create policy jobs_tenant_select on public.jobs for select to authenticated using (
  type in ('move_in', 'move_out') and status = 'done' and tenancy_id is not null
  and exists (select 1 from public.tenancies t where t.id = jobs.tenancy_id and t.tenant_id = auth.uid())
);

-- Each move-out item next to the same item at move-in, with the first photo of each.
create view public.move_comparison with (security_invoker = true) as
  select mo.id as move_out_job_id, mo.tenancy_id, mo.property_id, mi.id as move_in_job_id,
         o.id as checklist_item_id, o.position, o.room, o.item,
         i.condition as in_condition, i.note as in_note,
         (select ph.storage_path from public.photos ph where ph.checklist_item_id = i.id order by ph.taken_at limit 1) as in_photo,
         o.condition as out_condition, o.note as out_note,
         (select ph.storage_path from public.photos ph where ph.checklist_item_id = o.id order by ph.taken_at limit 1) as out_photo
    from public.jobs mo
    join public.checklist_items o on o.job_id = mo.id
    left join lateral (
      select j.id from public.jobs j
       where j.tenancy_id = mo.tenancy_id and j.type = 'move_in' and j.status = 'done'
       order by j.completed_at desc limit 1
    ) mi on true
    left join public.checklist_items i on i.job_id = mi.id and i.room = o.room
   where mo.type = 'move_out';
grant select on public.move_comparison to authenticated;

-- ---------------------------------------------------------------------------
-- Deposit deductions: the manager proposes, the owner decides, the tenant sees.
-- ---------------------------------------------------------------------------
create type public.deduction_status as enum ('proposed', 'approved', 'declined');

create table public.deductions (
  id uuid primary key default gen_random_uuid(),
  tenancy_id uuid not null references public.tenancies (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  move_out_job_id uuid references public.jobs (id),
  checklist_item_id uuid references public.checklist_items (id),
  description text not null,
  amount_inr numeric(12, 2) not null check (amount_inr > 0),
  status public.deduction_status not null default 'proposed',
  proposed_by uuid not null default auth.uid() references public.profiles (id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.deductions (tenancy_id);

alter table public.deductions enable row level security;
grant select, insert, delete on public.deductions to authenticated;

create policy deductions_select on public.deductions for select to authenticated using (
  public.is_staff() or public.owns_property(property_id) or public.manages_property(property_id)
  or exists (select 1 from public.tenancies t where t.id = deductions.tenancy_id and t.tenant_id = auth.uid())
);
create policy deductions_insert on public.deductions for insert to authenticated with check (
  proposed_by = auth.uid() and status = 'proposed'
  and (public.is_staff() or public.manages_property(property_id))
);
create policy deductions_delete on public.deductions for delete to authenticated
  using (status = 'proposed' and (public.is_staff() or proposed_by = auth.uid()));

create or replace function public.guard_deduction() returns trigger
language plpgsql as $$
declare
  t public.tenancies;
begin
  if tg_op = 'INSERT' then
    select * into t from public.tenancies where id = new.tenancy_id;
    new.property_id := t.property_id;
    if (select coalesce(sum(amount_inr), 0) from public.deductions
         where tenancy_id = new.tenancy_id and status <> 'declined') + new.amount_inr > t.deposit_inr then
      raise exception 'Deductions cannot be more than the deposit of ₹%', t.deposit_inr using errcode = '23514';
    end if;
    return new;
  end if;
  if not (public.is_trusted() or coalesce(current_setting('app.deduction_rpc', true), '') = 'on') then
    raise exception 'Only the owner decides a deduction, with decide_deduction' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger guard_deduction before insert or update on public.deductions
  for each row execute function public.guard_deduction();

create or replace function public.on_deduction_proposed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.properties;
begin
  select * into p from public.properties where id = new.property_id;
  perform public.notify(p.owner_id, p.id, 'deduction_proposed',
    'Deposit deduction to approve', new.description || ': ' || public.money(new.amount_inr) || '.',
    '/moveout/' || coalesce(new.move_out_job_id::text, new.tenancy_id::text));
  return null;
end $$;

create trigger on_deduction_proposed after insert on public.deductions
  for each row execute function public.on_deduction_proposed();

create or replace function public.decide_deduction(
  p_deduction uuid, p_decision public.approval_decision, p_note text default null
) returns public.deductions
language plpgsql security definer set search_path = '' as $$
declare
  d public.deductions;
  t public.tenancies;
begin
  select * into d from public.deductions where id = p_deduction for update;
  if d.id is null then raise exception 'No such deduction' using errcode = 'P0002'; end if;
  if not public.owns_property(d.property_id) then
    raise exception 'Only the owner can decide a deduction' using errcode = '42501';
  end if;
  if d.status <> 'proposed' then raise exception 'This deduction is already decided' using errcode = '23514'; end if;
  if p_decision = 'question' then
    raise exception 'Ask your manager in the chat instead' using errcode = '22023';
  end if;

  insert into public.approvals (property_id, subject_type, subject_id, decision, amount_inr, note)
  values (d.property_id, 'deduction', d.id, p_decision, d.amount_inr, p_note);

  perform set_config('app.deduction_rpc', 'on', true);
  update public.deductions set status = p_decision::text::public.deduction_status, decided_at = now()
   where id = d.id returning * into d;
  perform set_config('app.deduction_rpc', 'off', true);

  if d.status = 'approved' then
    select * into t from public.tenancies where id = d.tenancy_id;
    perform public.notify(t.tenant_id, d.property_id, 'deduction_approved',
      'Deposit deduction', d.description || ': ' || public.money(d.amount_inr)
        || ' will be taken from your deposit. The move-out report shows the photos.',
      '/moveout/' || coalesce(d.move_out_job_id::text, d.tenancy_id::text));
  end if;
  return d;
end $$;

-- What comes back to the tenant.
create view public.deposit_settlement with (security_invoker = true) as
  select t.id as tenancy_id, t.property_id, t.tenant_id, t.deposit_inr,
         coalesce(sum(d.amount_inr) filter (where d.status = 'approved'), 0) as approved_inr,
         coalesce(sum(d.amount_inr) filter (where d.status = 'proposed'), 0) as pending_inr,
         t.deposit_inr - coalesce(sum(d.amount_inr) filter (where d.status = 'approved'), 0) as refund_inr
    from public.tenancies t left join public.deductions d on d.tenancy_id = t.id
   group by t.id;
grant select on public.deposit_settlement to authenticated;

-- ---------------------------------------------------------------------------
-- O10: chat. One conversation per owner; the other side hears about it.
-- ---------------------------------------------------------------------------
alter table public.messages add column read_at timestamptz;

-- The other side marks a message read; nothing else about a message changes.
create or replace function public.guard_message() returns trigger
language plpgsql as $$
begin
  if public.is_trusted() then return new; end if;
  if (to_jsonb(new) - 'read_at') is distinct from (to_jsonb(old) - 'read_at') then
    raise exception 'Messages cannot be edited' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_message before update on public.messages
  for each row execute function public.guard_message();
create policy messages_mark_read on public.messages for update to authenticated
  using (sender_id <> auth.uid()
         and (owner_id = auth.uid() or public.is_staff()
              or exists (select 1 from public.properties p where p.owner_id = messages.owner_id and p.manager_id = auth.uid())))
  with check (sender_id <> auth.uid());

create or replace function public.on_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m uuid;
  preview text := coalesce(left(new.body, 140), 'Sent a file');
  who text;
begin
  if new.sender_id = new.owner_id then
    select coalesce(full_name, 'Your owner') into who from public.profiles where id = new.owner_id;
    -- The manager of the home it is about, or every manager of this owner's homes.
    for m in
      select distinct p.manager_id from public.properties p
       where p.owner_id = new.owner_id and p.manager_id is not null
         and (new.property_id is null or p.id = new.property_id)
    loop
      perform public.notify(m, new.property_id, 'message', 'Message from ' || who, preview, '/chat/' || new.owner_id);
    end loop;
  else
    select coalesce(full_name, 'Your manager') into who from public.profiles where id = new.sender_id;
    perform public.notify(new.owner_id, new.property_id, 'message', who, preview, '/chat');
  end if;
  return null;
end $$;

create trigger on_message after insert on public.messages
  for each row execute function public.on_message();

-- Office view: each owner's conversation, with what is waiting for a reply.
create view public.conversations with (security_invoker = true) as
  select m.owner_id, o.full_name as owner_name, o.country, o.time_zone,
         max(m.created_at) as last_at,
         count(*) filter (where m.sender_id = m.owner_id and m.read_at is null) as unread_from_owner,
         (array_agg(coalesce(m.body, 'File') order by m.created_at desc))[1] as last_body
    from public.messages m join public.profiles o on o.id = m.owner_id
   group by m.owner_id, o.full_name, o.country, o.time_zone;
grant select on public.conversations to authenticated;

-- T5: TDS reminders for tenants of NRI owners, and O12: pay our fees online.

-- O12: the office attaches a payment link (Razorpay or similar, card from
-- abroad) to an issued invoice; the owner app opens it. Provider-neutral.
alter table public.invoices add column payment_url text check (payment_url is null or payment_url ~ '^https://');


-- T5: tenants of owners who live abroad must deduct TDS from rent, deposit it
-- by the 7th of the next month, and file Form 27Q each quarter.
create or replace function public.tds_reminders(p_today date default current_date)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sent integer := 0;
  r record;
  last_month date := (date_trunc('month', p_today) - interval '1 month')::date;
  quarter_month boolean := extract(month from p_today) in (1, 4, 7, 10);
begin
  if not (public.is_staff() or public.is_trusted()) then
    raise exception 'Only the office or the backend can send TDS reminders' using errcode = '42501';
  end if;
  if extract(day from p_today) <> 2 then return 0; end if;

  for r in
    select distinct t.tenant_id, t.property_id, sum(rr.tds_inr) as tds
      from public.rent_records rr
      join public.tenancies t on t.id = rr.tenancy_id
      join public.properties p on p.id = t.property_id
      join public.profiles o on o.id = p.owner_id
     where rr.period = last_month and coalesce(o.country, 'IN') <> 'IN'
     group by t.tenant_id, t.property_id
  loop
    if not exists (select 1 from public.notifications n where n.recipient_id = r.tenant_id and n.kind = 'tds_deposit'
                     and n.created_at >= date_trunc('month', p_today)) then
      perform public.notify(r.tenant_id, r.property_id, 'tds_deposit', 'Deposit last month''s TDS by the 7th',
        case when r.tds > 0 then 'Pay ' || public.money(r.tds) || ' with challan 281 on the income tax portal, then keep the receipt.'
             else 'Your owner lives abroad, so TDS applies to rent. Ask your manager if you have not deducted it.' end,
        '/rent');
      sent := sent + 1;
    end if;
    if quarter_month and not exists (select 1 from public.notifications n where n.recipient_id = r.tenant_id
                                       and n.kind = 'tds_return' and n.created_at >= date_trunc('month', p_today)) then
      perform public.notify(r.tenant_id, r.property_id, 'tds_return', 'File Form 27Q this month',
        'File the quarterly TDS return and send Form 16A to the owner. Your manager can put you in touch with a CA.', '/rent');
      sent := sent + 1;
    end if;
  end loop;
  return sent;
end $$;
revoke execute on function public.tds_reminders(date) from public, anon;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('tds-reminders', '0 4 2 * *', 'select public.tds_reminders()');
  end if;
end $$;

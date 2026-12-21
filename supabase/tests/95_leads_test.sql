-- Listings, leads and showings tests.
\set ON_ERROR_STOP on
\set QUIET on

set role authenticated;

-- Home …002 (Owner Two, …b) is listed; Field One (…e) manages it.
select test.act_as('00000000-0000-0000-0000-00000000000f');
insert into public.listings (id, property_id, portal, rent_asked_inr) values
  ('75000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'NoBroker', 25000);
insert into public.leads (id, property_id, listing_id, name, phone, source) values
  ('76000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002',
   '75000000-0000-0000-0000-000000000001', 'Riya Patel', '+919811100000', 'NoBroker');

select test.act_as('00000000-0000-0000-0000-00000000000b');
select test.ok((select count(*) from public.listings) = 1, 'the owner sees where their home is listed');
select test.ok((select count(*) from public.leads) = 0, 'the owner does not see lead names and phones');
select test.fails($$select public.book_showing('76000000-0000-0000-0000-000000000001', now() + interval '1 day')$$,
                  'Only the office', 'owners cannot book showings');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select public.book_showing('76000000-0000-0000-0000-000000000001', now() + interval '1 day');
select test.ok((select status from public.leads) = 'showing_booked', 'booking a showing moves the lead on');

select test.act_as('00000000-0000-0000-0000-00000000000e');
select test.ok((select count(*) from public.notifications where kind = 'showing_booked') = 1, 'the manager hears about the showing');
update public.jobs set status = 'in_progress' where type = 'showing';
update public.jobs set status = 'done', outcome = 'interested', notes = 'Family of 3, wants to move in 1 Feb' where type = 'showing';
select test.ok((select status = 'shown' and notes like '%Family of 3%' from public.leads), 'the showing outcome reaches the lead');

select test.ok((select code is not null from public.invite_lead('76000000-0000-0000-0000-000000000001')),
               'an interested lead gets an invite code');
select test.ok((select invite_id from public.leads) = (select id from public.invite_lead('76000000-0000-0000-0000-000000000001')),
               'inviting twice gives the same code');
select test.ok((select invited = 1 from public.lead_funnel where property_id = '10000000-0000-0000-0000-000000000002'),
               'the funnel counts the invite');

\echo 'Leads tests passed.'

-- A8 reports.
select test.act_as('00000000-0000-0000-0000-00000000000f');
select test.ok((select homes >= 1 from public.manager_report where manager_id = '00000000-0000-0000-0000-00000000000e'),
               'the manager report counts each manager''s homes');
select test.ok((select count(*) from public.vacancy_report where property_id = '10000000-0000-0000-0000-000000000002') = 1,
               'the vacancy report lists the empty home');
select test.act_as('00000000-0000-0000-0000-00000000000b');
select test.ok((select count(*) from public.manager_report) = 0, 'owners do not see the manager report');

-- T5: TDS reminders for the tenant of an owner abroad (Owner One lives in the US).
reset role;
insert into public.rent_records (tenancy_id, period, due_on, amount_inr, tds_inr, status)
values ('20000000-0000-0000-0000-000000000001', (date_trunc('month', current_date) - interval '1 month')::date,
        (date_trunc('month', current_date) - interval '1 month')::date + 4, 22000, 6864, 'confirmed');
set role authenticated;
select test.act_as('00000000-0000-0000-0000-00000000000f');
select test.ok(public.tds_reminders(date_trunc('month', current_date)::date + 5) = 0, 'TDS reminders go out on the 2nd only');
select test.ok(public.tds_reminders(date_trunc('month', current_date)::date + 1) >= 1, 'TDS reminders go out on the 2nd');
select test.ok(public.tds_reminders(date_trunc('month', current_date)::date + 1) = 0, 'and only once a month');
select test.act_as('00000000-0000-0000-0000-00000000000c');
select test.ok((select body from public.notifications where kind = 'tds_deposit') like 'Pay ₹6,864 with challan 281%',
               'the tenant is told how much TDS to deposit');

-- O12: an issued invoice can carry a payment link; a draft's amount is still frozen once issued.
select test.act_as('00000000-0000-0000-0000-00000000000f');
update public.invoices set payment_url = 'https://rzp.io/l/example' where status in ('issued', 'paid');
select test.ok((select count(*) from public.invoices where payment_url is not null) >= 1, 'the office adds a payment link');
select test.fails($$update public.invoices set payment_url = 'http://insecure.example' where status = 'paid'$$,
                  'check constraint', 'payment links must be https');

\echo 'TDS and payment link tests passed.'

-- Phones from Supabase Auth arrive without '+'; profiles keep E.164.
reset role;
insert into auth.users (id, phone, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f9', '14165550199', '{"full_name":"Plus Test"}');
select test.ok((select phone from public.profiles where id = '00000000-0000-0000-0000-0000000000f9') = '+14165550199',
               'phones are stored with their + in profiles');

-- Field managers see only the people they work with.
set role authenticated;
select test.act_as('00000000-0000-0000-0000-00000000000e');
select test.ok((select count(*) from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 1,
               'a field manager sees the owner of a home they manage');
select test.ok((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000c1') = 0,
               'a field manager does not see tenants of homes they do not manage');
select test.ok((select count(*) from public.profiles where id = '00000000-0000-0000-0000-00000000000f') = 1,
               'a field manager sees the office staff');
select test.act_as('00000000-0000-0000-0000-00000000000b');
select test.ok((select count(*) from public.jobs where type = 'showing' and coalesce(notes, '') like '%+91981110%') = 0,
               'the owner does not see a lead''s phone on the showing');
select test.act_as('00000000-0000-0000-0000-00000000000e');
select test.ok((select count(*) from public.documents where kind = 'tax') = 0, 'managers do not see the owner''s tax papers');
select test.ok((select count(*) from public.documents where kind = 'payment_proof') >= 1, 'managers see rent receipts');

-- PAN: only the owner and the office.
select test.act_as('00000000-0000-0000-0000-0000000000a2');
select test.fails($$select pan_number from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'$$,
                  'permission denied', 'a manager cannot read an owner''s PAN');
select test.fails($$select public.owner_pan('00000000-0000-0000-0000-0000000000a1')$$, 'Only the office', 'nor through the office function');
select test.act_as('00000000-0000-0000-0000-0000000000a1');
select test.ok(public.my_pan() = 'ABCDE1234F', 'the owner reads their own PAN');
select test.act_as('00000000-0000-0000-0000-00000000000f');
select test.ok(public.owner_pan('00000000-0000-0000-0000-0000000000a1') = 'ABCDE1234F', 'the office reads it');

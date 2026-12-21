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

-- KPI tests: the office sees the ten numbers; nobody else does.
\set ON_ERROR_STOP on
\set QUIET on

set role authenticated;

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.fails($$select * from public.kpis()$$, 'Only the office', 'owners cannot see KPIs');
-- The owner rates the finished move-out report.
insert into public.ratings (job_id, property_id, stars) values
  ('60000000-0000-0000-0000-000000000072', '10000000-0000-0000-0000-000000000001', 5);
select test.fails($$insert into public.ratings (job_id, property_id, stars)
                    values ('60000000-0000-0000-0000-000000000072', '10000000-0000-0000-0000-000000000001', 4)$$,
                  'duplicate', 'one rating per report');

select test.act_as('00000000-0000-0000-0000-00000000000c');
select test.fails($$insert into public.ratings (job_id, property_id, stars)
                    values ('60000000-0000-0000-0000-000000000072', '10000000-0000-0000-0000-000000000001', 1)$$,
                  'row-level security', 'tenants cannot rate the owner''s reports');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select test.ok((select count(*) from public.kpis()) = 10, 'the office sees all ten KPIs');
select test.ok((select value from public.kpis() where key = 'owner_rating') = 5, 'the owner rating is the average of ratings');
select test.ok((select value from public.kpis() where key = 'homes') >= 2, 'homes under management are counted');
select test.ok((select value from public.kpis() where key = 'occupancy') = 100, 'the one rented-plan home is let');
select test.ok((select value from public.kpis() where key = 'approval_rate') is not null, 'the approval rate is measured');

reset role;
update public.properties set status = 'listed' where id = '10000000-0000-0000-0000-000000000002';
select test.ok((select listed_at is not null from public.properties where id = '10000000-0000-0000-0000-000000000002'),
               'listing a home records when, for days to let');

\echo 'KPI tests passed.'

-- Owners cannot touch fees or signing stamps; they can set an emergency limit.
set role authenticated;
select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.fails($$update public.properties set home_care_fee_inr = 0 where id = '10000000-0000-0000-0000-000000000001'$$,
                  'Only the office', 'owners cannot change their fee');
select test.fails($$update public.properties set management_signed_at = now() where id = '10000000-0000-0000-0000-000000000001'$$,
                  'Only the office', 'owners cannot mark the management agreement signed');
update public.properties set emergency_limit_inr = 5000 where id = '10000000-0000-0000-0000-000000000001';
select test.ok((select emergency_limit_inr from public.properties where id = '10000000-0000-0000-0000-000000000001') = 5000,
               'owners set an emergency limit for urgent repairs');
select test.fails($$update public.properties set emergency_limit_inr = 100000 where id = '10000000-0000-0000-0000-000000000001'$$,
                  'between', 'the emergency limit has a ceiling');

-- Field managers cannot reassign or move their jobs.
select test.act_as('00000000-0000-0000-0000-00000000000e');
select test.fails($$update public.jobs set due_on = due_on + 30 where assignee_id = auth.uid()$$, 'Ask the office',
                  'a field manager cannot push back their own due dates');

-- The tenant of …002 (Applicant Two, …d) gives notice; the move-out is booked.
select test.act_as('00000000-0000-0000-0000-00000000000d');
select test.fails($$select public.give_notice(current_date + 7)$$, 'one month', 'notice needs a month');
select test.ok((select type = 'move_out' and due_on = current_date + 60 from public.give_notice(current_date + 60)),
               'giving notice books the move-out check');
select test.ok((select status = 'notice' and notice_given_on = current_date from public.tenancies
                 where id = '20000000-0000-0000-0000-000000000002'), 'the tenancy is under notice');
select test.fails($$select public.give_notice(current_date + 60)$$, 'No active tenancy', 'notice is given once');
select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select count(*) from public.notifications where kind = 'tenant_notice') = 1, 'the owner hears about the notice');

\echo 'Limits and notice tests passed.'

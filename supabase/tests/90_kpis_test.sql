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

-- Sprint 3 tests: inspection scheduling, reports and the key log.
\set ON_ERROR_STOP on
\set QUIET on

set role authenticated;

-- Property ...002 (Owner Two) is vacant with no manager; property ...001 is
-- rented and had a quarterly inspection done today in 10_rules_test.sql.
select test.act_as('00000000-0000-0000-0000-00000000000b');
select test.fails($$select public.schedule_inspections()$$, 'Only the office', 'owners cannot schedule inspections');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select public.schedule_inspections();
select test.ok((select count(*) from public.jobs where property_id = '10000000-0000-0000-0000-000000000002'
                 and type = 'vacant_inspection' and status = 'scheduled') = 1,
               'an empty home gets a monthly inspection');
select test.ok((select count(*) from public.jobs where property_id = '10000000-0000-0000-0000-000000000001'
                 and type = 'quarterly_inspection' and status = 'scheduled') = 0,
               'a rented home inspected today is not booked again yet');
select public.schedule_inspections();
select test.ok((select count(*) from public.jobs where property_id = '10000000-0000-0000-0000-000000000002'
                 and type = 'vacant_inspection') = 1,
               'running the scheduler twice books nothing twice');
select test.ok((select count(*) from public.checklist_items ci join public.jobs j on j.id = ci.job_id
                 where j.property_id = '10000000-0000-0000-0000-000000000002' and j.type = 'vacant_inspection') = 6,
               'the inspection gets the empty-home checklist');

-- Three months on, the rented home is due again.
select public.schedule_inspections(current_date + 80);
select test.ok((select due_on from public.jobs where property_id = '10000000-0000-0000-0000-000000000001'
                 and type = 'quarterly_inspection' and status = 'scheduled')
               = (current_date + interval '3 months')::date,
               'a rented home is booked three months after its last inspection');

-- The owner hears when the report is ready, with how many issues.
reset role;
update public.properties set manager_id = '00000000-0000-0000-0000-00000000000e'
 where id = '10000000-0000-0000-0000-000000000002';
update public.jobs set assignee_id = '00000000-0000-0000-0000-00000000000e'
 where property_id = '10000000-0000-0000-0000-000000000002' and type = 'vacant_inspection';
set role authenticated;

select test.act_as('00000000-0000-0000-0000-00000000000e');
update public.jobs set status = 'in_progress'
 where property_id = '10000000-0000-0000-0000-000000000002' and type = 'vacant_inspection';
update public.checklist_items ci set condition = case when ci.position = 4 then 'issue'::public.item_condition else 'ok' end,
       note = case when ci.position = 4 then 'Damp patch on bedroom ceiling' end
  from public.jobs j
 where j.id = ci.job_id and j.property_id = '10000000-0000-0000-0000-000000000002';
insert into public.photos (property_id, job_id, checklist_item_id, room, storage_path, taken_at)
select j.property_id, j.id, ci.id, ci.room, j.property_id || '/inspections/' || ci.id || '.jpg', now()
  from public.checklist_items ci join public.jobs j on j.id = ci.job_id
 where j.property_id = '10000000-0000-0000-0000-000000000002' and ci.photo_required;
update public.jobs set status = 'done'
 where property_id = '10000000-0000-0000-0000-000000000002' and type = 'vacant_inspection';

select test.act_as('00000000-0000-0000-0000-00000000000b');
select test.ok((select body from public.notifications where kind = 'report_ready') = '1 item needs attention.',
               'the owner is told the report is ready and how many items need attention');
select test.ok((select count(*) from public.checklist_items) = 6 and (select count(*) from public.photos) = 5,
               'the owner sees the whole report: every item and photo');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select test.ok((select sum(within_24h) from public.inspection_kpis) >= 1,
               'the office sees how many reports were delivered within 24 hours');

-- F4: key log
select test.act_as('00000000-0000-0000-0000-00000000000e');
insert into public.keys (id, property_id, label, holder_name)
values ('71000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'Main door set 1', 'Owner''s brother');
select public.hand_over_key('71000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000e');
select test.ok((select holder_id from public.keys where id = '71000000-0000-0000-0000-000000000001') = '00000000-0000-0000-0000-00000000000e',
               'the manager records taking the key');
select test.ok((select from_holder || ' -> ' || to_holder from public.key_events
                 where key_id = '71000000-0000-0000-0000-000000000001') = 'Owner''s brother -> Field One',
               'every hand-over is logged from and to');
select test.fails($$select public.hand_over_key('71000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c')$$,
                  'police registration', 'keys cannot go to a tenant without a signed agreement and police registration');
select test.fails($$select public.hand_over_key('71000000-0000-0000-0000-000000000001', null, ' ')$$,
                  'Say who has the key', 'a hand-over must say who has the key');

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.fails($$select public.hand_over_key('71000000-0000-0000-0000-000000000001', null, 'Me')$$,
                  'Key not found', 'another owner cannot move someone''s keys');

\echo 'Inspection tests passed.'

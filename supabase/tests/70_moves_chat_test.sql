-- Sprint 6 tests: move-in and move-out reports, deposit deductions and chat.
\set ON_ERROR_STOP on
\set QUIET on

set role authenticated;

-- Tenancy …001: Tenant One (…c) in Owner One's (…a) home …001, deposit ₹44,000,
-- managed by Field One (…e). Office One is …f.
select test.act_as('00000000-0000-0000-0000-00000000000f');
insert into public.jobs (id, property_id, tenancy_id, type, assignee_id, due_on) values
  ('60000000-0000-0000-0000-000000000071', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000001', 'move_in', '00000000-0000-0000-0000-00000000000e', current_date - 300),
  ('60000000-0000-0000-0000-000000000072', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000001', 'move_out', '00000000-0000-0000-0000-00000000000e', current_date);

-- The manager does both visits: all fine at move-in, a damaged kitchen at move-out.
select test.act_as('00000000-0000-0000-0000-00000000000e');
update public.jobs set status = 'in_progress' where id in ('60000000-0000-0000-0000-000000000071', '60000000-0000-0000-0000-000000000072');
update public.checklist_items set condition = 'ok' where job_id = '60000000-0000-0000-0000-000000000071';
update public.checklist_items
   set condition = case when room = 'Kitchen' then 'issue'::public.item_condition else 'ok' end,
       note = case when room = 'Kitchen' then 'Cabinet door broken' end
 where job_id = '60000000-0000-0000-0000-000000000072';
insert into public.photos (property_id, job_id, checklist_item_id, room, storage_path, taken_at)
select j.property_id, j.id, ci.id, ci.room, j.property_id || '/moves/' || ci.id || '.jpg', now()
  from public.checklist_items ci join public.jobs j on j.id = ci.job_id
 where j.id in ('60000000-0000-0000-0000-000000000071', '60000000-0000-0000-0000-000000000072');
update public.jobs set status = 'done' where id = '60000000-0000-0000-0000-000000000071';
update public.jobs set status = 'done' where id = '60000000-0000-0000-0000-000000000072';

select test.act_as('00000000-0000-0000-0000-00000000000c');
select test.ok((select count(*) from public.jobs where type in ('move_in', 'move_out')) = 2,
               'the tenant sees their move-in and move-out reports');
select test.ok((select count(*) from public.jobs where type = 'quarterly_inspection') = 0,
               'the tenant does not see other inspections');
select test.ok((select count(*) from public.move_comparison
                 where move_out_job_id = '60000000-0000-0000-0000-000000000072'
                   and in_photo is not null and out_photo is not null) = 6,
               'every move-out item sits next to its move-in photo');
select test.ok((select in_condition = 'ok' and out_condition = 'issue' from public.move_comparison
                 where room = 'Kitchen'), 'the kitchen shows fine at move-in and damaged at move-out');

-- Deductions: the manager proposes; the tenant cannot.
select test.fails($$insert into public.deductions (tenancy_id, property_id, description, amount_inr)
                    values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'x', 1)$$,
                  'row-level security', 'tenants cannot propose deductions');

select test.act_as('00000000-0000-0000-0000-00000000000e');
select test.fails($$insert into public.deductions (tenancy_id, property_id, description, amount_inr)
                    values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Everything', 50000)$$,
                  'more than the deposit', 'deductions cannot exceed the deposit');
insert into public.deductions (id, tenancy_id, property_id, move_out_job_id, checklist_item_id, description, amount_inr)
select '74000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
       '60000000-0000-0000-0000-000000000072', checklist_item_id, 'Kitchen cabinet door replacement', 2500
  from public.move_comparison where room = 'Kitchen';
insert into public.deductions (id, tenancy_id, property_id, move_out_job_id, description, amount_inr) values
  ('74000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   '60000000-0000-0000-0000-000000000072', 'Deep cleaning', 1500);
select test.fails($$update public.deductions set status = 'approved'$$, 'permission denied',
                  'a manager cannot approve their own deduction');

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select count(*) from public.notifications where kind = 'deduction_proposed') = 2,
               'the owner is asked about each deduction');
select public.decide_deduction('74000000-0000-0000-0000-000000000001', 'approved');
select public.decide_deduction('74000000-0000-0000-0000-000000000002', 'declined', 'Normal wear, please waive');
select test.fails($$select public.decide_deduction('74000000-0000-0000-0000-000000000001', 'declined')$$,
                  'already decided', 'a decision cannot be changed');
select test.ok((select count(*) from public.approvals where subject_type = 'deduction') = 2,
               'each decision is kept in the approvals record');

select test.act_as('00000000-0000-0000-0000-00000000000c');
select test.fails($$select public.decide_deduction('74000000-0000-0000-0000-000000000001', 'declined')$$,
                  'Only the owner', 'the tenant cannot decide deductions');
select test.ok((select approved_inr = 2500 and refund_inr = 41500 from public.deposit_settlement
                 where tenancy_id = '20000000-0000-0000-0000-000000000001'),
               'the tenant sees ₹41,500 of the ₹44,000 deposit coming back');
select test.ok((select count(*) from public.notifications where kind = 'deduction_approved') = 1,
               'the tenant hears only about the approved deduction');

-- Chat: the owner writes, the manager hears and replies, the owner hears.
select test.act_as('00000000-0000-0000-0000-00000000000a');
insert into public.messages (owner_id, property_id, body) values
  ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'When is the next inspection?');

select test.act_as('00000000-0000-0000-0000-00000000000e');
select test.ok((select count(*) from public.notifications where kind = 'message') = 1, 'the manager hears about the message');
select test.ok((select unread_from_owner from public.conversations where owner_id = '00000000-0000-0000-0000-00000000000a') = 1,
               'the conversation shows one unread message');
update public.messages set read_at = now() where owner_id = '00000000-0000-0000-0000-00000000000a';
select test.fails($$update public.messages set body = 'changed'$$, 'cannot be edited', 'messages cannot be edited');
insert into public.messages (owner_id, property_id, body) values
  ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'Booked for 14 Jan, photos the same day.');

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select title from public.notifications where kind = 'message') = 'Field One',
               'the owner hears the reply from their manager by name');
select test.ok((select count(*) from public.messages) = 2, 'the owner sees the whole conversation');

select test.act_as('00000000-0000-0000-0000-00000000000b');
select test.ok((select count(*) from public.messages) = 0, 'another owner sees none of it');
select test.fails($$insert into public.messages (owner_id, body) values ('00000000-0000-0000-0000-00000000000a', 'hi')$$,
                  'row-level security', 'another owner cannot write into it');

\echo 'Move and chat tests passed.'

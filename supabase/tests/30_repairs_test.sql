-- Sprint 2 tests: who hears about a repair and its quote.
-- Runs after 20_onboarding_test.sql and reuses its people and properties.
\set ON_ERROR_STOP on
\set QUIET on

set role authenticated;

-- Tenant One rents property ...001 (manager: Field One ...e, owner: Owner One ...a)
select test.act_as('00000000-0000-0000-0000-00000000000c');
insert into public.repair_requests (id, property_id, tenancy_id, category, description)
values ('40000000-0000-0000-0000-000000000031', '10000000-0000-0000-0000-000000000001',
        '20000000-0000-0000-0000-000000000001', 'electrical', 'Bedroom fan not working');

select test.act_as('00000000-0000-0000-0000-00000000000e');
select test.ok((select count(*) from public.notifications
                 where kind = 'repair_reported' and link = '/repair/40000000-0000-0000-0000-000000000031') = 1,
               'the manager hears about a new repair');

insert into public.quotes (id, repair_request_id, property_id, vendor_id)
values ('50000000-0000-0000-0000-000000000031', '40000000-0000-0000-0000-000000000031',
        '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001');
select test.ok((select status from public.repair_requests where id = '40000000-0000-0000-0000-000000000031') = 'quoting',
               'starting a quote moves the repair to quoting');
insert into public.quote_lines (quote_id, description, unit_rate_inr)
values ('50000000-0000-0000-0000-000000000031', 'Replace fan capacitor', 450);
select public.send_quote('50000000-0000-0000-0000-000000000031');

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select title from public.notifications where kind = 'quote_sent'
                 and link = '/quote/50000000-0000-0000-0000-000000000031') = 'Repair quote to approve: ₹450',
               'the owner is told a quote is waiting, with the amount');
select test.ok((select name from public.quote_vendors where quote_id = '50000000-0000-0000-0000-000000000031')
               = 'Ramesh Plumbing', 'the owner sees the vendor named on the quote');
select test.ok((select count(*) from public.notifications where recipient_id <> auth.uid()) = 0,
               'people only see their own notifications');
select test.fails($$update public.notifications set title = 'x' where recipient_id = auth.uid()$$,
                  'Only read_at', 'a notification''s text cannot be changed');
update public.notifications set read_at = now() where recipient_id = auth.uid();
select test.ok((select count(*) from public.notifications where read_at is null) = 0,
               'the owner marks notifications as read');
select test.fails($$select public.notify(auth.uid(), null, 'x', 'x', 'x', null)$$,
                  'permission denied', 'people cannot send notifications themselves');

select public.decide_quote('50000000-0000-0000-0000-000000000031', 'question', 'Can the fan be repaired instead?');

select test.act_as('00000000-0000-0000-0000-00000000000e');
select test.ok((select body from public.notifications where kind = 'quote_decided'
                 and link = '/quote/50000000-0000-0000-0000-000000000031') = 'Can the fan be repaired instead?',
               'the manager sees the owner''s question');
select test.ok((select vendor_id is not null from public.quotes where id = '50000000-0000-0000-0000-000000000031'),
               'a quote with a question keeps its vendor');

-- The manager answers by sending the quote again; the owner approves.
select public.send_quote('50000000-0000-0000-0000-000000000031');
select test.act_as('00000000-0000-0000-0000-00000000000a');
select public.decide_quote('50000000-0000-0000-0000-000000000031', 'approved');
select test.ok((select count(*) from public.approvals where subject_id = '50000000-0000-0000-0000-000000000031') = 2,
               'both the question and the approval are on record');

select test.act_as('00000000-0000-0000-0000-00000000000e');
insert into public.jobs (id, property_id, type, assignee_id, repair_request_id, vendor_id, due_on, status)
values ('60000000-0000-0000-0000-000000000031', '10000000-0000-0000-0000-000000000001', 'vendor_job',
        '00000000-0000-0000-0000-00000000000e', '40000000-0000-0000-0000-000000000031',
        '30000000-0000-0000-0000-000000000001', current_date, 'in_progress');
insert into public.photos (property_id, job_id, phase, storage_path, taken_at) values
  ('10000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000031', 'before', '10000000-0000-0000-0000-000000000001/r/b.jpg', now()),
  ('10000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000031', 'after', '10000000-0000-0000-0000-000000000001/r/a.jpg', now());
update public.jobs set status = 'done' where id = '60000000-0000-0000-0000-000000000031';

select test.act_as('00000000-0000-0000-0000-00000000000c');
select test.ok((select count(*) from public.notifications where kind = 'repair_done'
                 and link = '/repair/40000000-0000-0000-0000-000000000031') = 1,
               'the tenant hears the repair is finished');

-- The field app's quote flow: edit a draft's lines, then send.
select test.act_as('00000000-0000-0000-0000-00000000000e');
insert into public.repair_requests (id, property_id, category, description)
values ('40000000-0000-0000-0000-000000000032', '10000000-0000-0000-0000-000000000001', 'plumbing', 'Flush leaking');
insert into public.quotes (id, repair_request_id, property_id, vendor_id)
values ('50000000-0000-0000-0000-000000000032', '40000000-0000-0000-0000-000000000032',
        '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001');
insert into public.quote_lines (quote_id, description, unit_rate_inr)
values ('50000000-0000-0000-0000-000000000032', 'Old line', 999);
delete from public.quote_lines where quote_id = '50000000-0000-0000-0000-000000000032';
insert into public.quote_lines (quote_id, description, quantity, unit_rate_inr)
values ('50000000-0000-0000-0000-000000000032', 'Replace flush valve', 1, 550);
update public.quotes set note = 'Valve is cracked' where id = '50000000-0000-0000-0000-000000000032';
select public.send_quote('50000000-0000-0000-0000-000000000032');
select test.ok((select total_inr from public.quotes where id = '50000000-0000-0000-0000-000000000032') = 550,
               'a manager edits a draft quote''s lines before sending');

-- A tenant attaches photos only to their own home's repairs.
select test.act_as('00000000-0000-0000-0000-00000000000c');
insert into public.photos (property_id, repair_request_id, phase, storage_path, taken_at)
values ('10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000032', 'before',
        '10000000-0000-0000-0000-000000000001/repairs/x/tenant.jpg', now());
select test.fails($$insert into public.photos (property_id, phase, storage_path, taken_at)
                    values ('10000000-0000-0000-0000-000000000001', 'general', 'x.jpg', now())$$,
                  'row-level security', 'a tenant cannot add general photos of the home');

\echo 'Repair tests passed.'

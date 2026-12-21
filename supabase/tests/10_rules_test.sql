-- Tests for the MVP doc's acceptance criteria and the row-level security rules.
-- Run with scripts/test-db.sh. Any failed check stops the run with an error.
\set ON_ERROR_STOP on
\set QUIET on

-- ---------------------------------------------------------------------------
-- Test helpers
-- ---------------------------------------------------------------------------
create schema test;
grant usage on schema test to authenticated;

create function test.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false);
end $$;

create function test.ok(p_cond boolean, p_what text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'FAILED: %', p_what; end if;
  raise notice 'ok - %', p_what;
end $$;

-- Runs p_sql and passes only if it fails with a message containing p_match.
create function test.fails(p_sql text, p_match text, p_what text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if position(p_match in sqlerrm) > 0 then
      raise notice 'ok - %', p_what;
      return;
    end if;
    raise exception 'FAILED: % (wrong error: %)', p_what, sqlerrm;
  end;
  raise exception 'FAILED: % (no error)', p_what;
end $$;

grant execute on all functions in schema test to authenticated;

-- ---------------------------------------------------------------------------
-- People and properties (set up as the backend)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, phone, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'owner1@example.com', null, '{"full_name":"Owner One","country":"US","time_zone":"America/New_York"}'),
  ('00000000-0000-0000-0000-00000000000b', 'owner2@example.com', null, '{"full_name":"Owner Two","country":"GB"}'),
  ('00000000-0000-0000-0000-00000000000c', null, '+919800000001', '{"full_name":"Tenant One","role":"tenant"}'),
  ('00000000-0000-0000-0000-00000000000d', null, '+919800000002', '{"full_name":"Applicant Two","role":"tenant"}'),
  ('00000000-0000-0000-0000-00000000000e', null, '+919800000003', '{"full_name":"Field One","role":"office"}'),
  ('00000000-0000-0000-0000-00000000000f', 'ops@example.com', null, '{"full_name":"Office One"}');

select test.ok((select role from public.profiles where id = '00000000-0000-0000-0000-00000000000e') = 'owner',
               'sign-up cannot claim a staff role');
select test.ok((select role from public.profiles where id = '00000000-0000-0000-0000-00000000000c') = 'tenant',
               'tenants can sign up as tenants');

update public.profiles set role = 'field' where id = '00000000-0000-0000-0000-00000000000e';
update public.profiles set role = 'office' where id = '00000000-0000-0000-0000-00000000000f';

insert into public.properties (id, owner_id, manager_id, address_line, area, status, plan) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a',
   '00000000-0000-0000-0000-00000000000e', 'B-402, Shivalik Heights', 'Satellite', 'rented', 'rent_and_manage'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b',
   null, '12 Sundarvan Society', 'Bopal', 'vacant', 'home_care');

insert into public.tenancies (id, property_id, tenant_id, status, rent_inr, deposit_inr, start_on, end_on,
                              agreement_signed_at, police_registered_at, keys_handed_over_at) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-00000000000c', 'active', 22000, 44000, current_date - 300, current_date + 40,
   now() - interval '300 days', now() - interval '300 days', now() - interval '300 days');

insert into public.vendors (id, name, trade, phone) values
  ('30000000-0000-0000-0000-000000000001', 'Ramesh Plumbing', 'plumber', '+919811111111');
insert into public.rate_card (id, trade, item, rate_inr) values
  ('31000000-0000-0000-0000-000000000001', 'plumber', 'Replace tap cartridge', 650);

set role authenticated;

-- ---------------------------------------------------------------------------
-- Privacy between owners and roles
-- ---------------------------------------------------------------------------
select test.act_as('00000000-0000-0000-0000-00000000000b');
select test.ok((select count(*) from public.properties where id = '10000000-0000-0000-0000-000000000001') = 0,
               'an owner cannot see another owner''s property');
select test.ok((select count(*) from public.tenancies) = 0, 'an owner cannot see another owner''s tenancy');
select test.ok(not public.can_see_storage_path('10000000-0000-0000-0000-000000000001/inspections/a.jpg'),
               'an owner cannot open another owner''s photos');

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select count(*) from public.properties) = 1, 'an owner sees only their own property');
select test.ok(public.can_see_storage_path('10000000-0000-0000-0000-000000000001/inspections/a.jpg'),
               'an owner can open their own property''s photos');
select test.fails($$update public.profiles set role = 'admin' where id = auth.uid()$$,
                  'Only an admin can change a role', 'an owner cannot make themselves admin');
select test.fails($$update public.properties set manager_id = auth.uid() where id = '10000000-0000-0000-0000-000000000001'$$,
                  'Only the office', 'an owner cannot assign a manager');
select test.ok((select count(*) from public.vendors) = 0, 'owners do not see the vendor list');

select test.act_as(null);
select test.ok((select count(*) from public.properties) = 0, 'a signed-out caller sees nothing');

-- ---------------------------------------------------------------------------
-- Flow 3: repair with owner approval
-- ---------------------------------------------------------------------------
select test.act_as('00000000-0000-0000-0000-00000000000c');
insert into public.repair_requests (id, property_id, tenancy_id, category, description)
values ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
        '20000000-0000-0000-0000-000000000001', 'plumbing', 'Kitchen tap leaking');
insert into public.photos (property_id, repair_request_id, phase, storage_path, taken_at)
values ('10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'before',
        '10000000-0000-0000-0000-000000000001/repairs/leak.jpg', now());
select test.ok(true, 'a tenant reports a repair with a photo');
select test.fails($$insert into public.repair_requests (property_id, category, description)
                    values ('10000000-0000-0000-0000-000000000002', 'plumbing', 'x')$$,
                  'row-level security', 'a tenant cannot report a repair at someone else''s home');

select test.act_as('00000000-0000-0000-0000-00000000000e');
insert into public.quotes (id, repair_request_id, property_id, vendor_id)
values ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001',
        '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001');
insert into public.quote_lines (quote_id, rate_card_id, description, quantity, unit_rate_inr) values
  ('50000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'Replace tap cartridge', 2, 650),
  ('50000000-0000-0000-0000-000000000001', null, 'Visit charge', 1, 200);
select test.ok((select total_inr from public.quotes where id = '50000000-0000-0000-0000-000000000001') = 1500,
               'quote total follows its lines');
insert into public.jobs (id, property_id, type, assignee_id, repair_request_id, vendor_id, due_on)
values ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'vendor_job',
        '00000000-0000-0000-0000-00000000000e', '40000000-0000-0000-0000-000000000001',
        '30000000-0000-0000-0000-000000000001', current_date + 1);
select test.fails($$update public.jobs set status = 'in_progress' where id = '60000000-0000-0000-0000-000000000001'$$,
                  'cannot start until the owner approves', 'no repair starts without the owner''s approval');
select test.fails($$update public.quotes set status = 'approved' where id = '50000000-0000-0000-0000-000000000001'$$,
                  'Use send_quote or decide_quote', 'a manager cannot approve a quote themselves');

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select count(*) from public.quotes) = 0, 'the owner does not see a draft quote');

select test.act_as('00000000-0000-0000-0000-00000000000e');
select public.send_quote('50000000-0000-0000-0000-000000000001');
select test.fails($$update public.quote_lines set unit_rate_inr = 9999 where quote_id = '50000000-0000-0000-0000-000000000001'$$,
                  'cannot be changed after it is sent', 'a sent quote cannot be edited');

select test.act_as('00000000-0000-0000-0000-00000000000b');
select test.fails($$select public.decide_quote('50000000-0000-0000-0000-000000000001', 'approved')$$,
                  'Quote not found', 'another owner cannot approve the quote');

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select status from public.repair_requests where id = '40000000-0000-0000-0000-000000000001') = 'awaiting_approval',
               'the owner sees the repair waiting for approval');
select test.fails($$select public.decide_quote('50000000-0000-0000-0000-000000000001', 'question', '')$$,
                  'Write the question', 'a question needs words');
select public.decide_quote('50000000-0000-0000-0000-000000000001', 'approved', 'Go ahead');
select test.ok((select amount_inr = 1500 and decided_by = auth.uid() and decided_at is not null
                  from public.approvals where subject_id = '50000000-0000-0000-0000-000000000001'),
               'the approval records who, when and the amount');
update public.approvals set amount_inr = 1 where subject_id = '50000000-0000-0000-0000-000000000001';
select test.ok((select amount_inr from public.approvals where subject_id = '50000000-0000-0000-0000-000000000001') = 1500,
               'an owner cannot change an approval');
reset role;
select test.fails($$update public.approvals set amount_inr = 1 where subject_id = '50000000-0000-0000-0000-000000000001'$$,
                  'cannot be changed', 'not even the backend can change an approval');
set role authenticated;
select test.fails($$select public.decide_quote('50000000-0000-0000-0000-000000000001', 'declined')$$,
                  'not waiting for a decision', 'a quote cannot be decided twice');

select test.act_as('00000000-0000-0000-0000-00000000000e');
update public.jobs set status = 'in_progress' where id = '60000000-0000-0000-0000-000000000001';
select test.ok(true, 'the approved repair can start');
select test.fails($$update public.jobs set status = 'done' where id = '60000000-0000-0000-0000-000000000001'$$,
                  'before and one after photo', 'a repair cannot close without an after photo');
insert into public.photos (property_id, job_id, phase, storage_path, taken_at, latitude, longitude)
values ('10000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'after',
        '10000000-0000-0000-0000-000000000001/repairs/fixed.jpg', now(), 23.0225, 72.5714);
update public.jobs set status = 'done' where id = '60000000-0000-0000-0000-000000000001';
select test.ok((select status from public.repair_requests where id = '40000000-0000-0000-0000-000000000001') = 'done',
               'closing the job closes the repair');

-- Emergency limit: an urgent repair within the owner's limit starts without waiting
reset role;
update public.properties set emergency_limit_inr = 2000 where id = '10000000-0000-0000-0000-000000000001';
set role authenticated;
select test.act_as('00000000-0000-0000-0000-00000000000c');
insert into public.repair_requests (id, property_id, category, description, urgent)
values ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'plumbing', 'Pipe burst', true);
select test.act_as('00000000-0000-0000-0000-00000000000e');
insert into public.quotes (id, repair_request_id, property_id)
values ('50000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001');
insert into public.quote_lines (quote_id, description, unit_rate_inr)
values ('50000000-0000-0000-0000-000000000002', 'Emergency pipe joint', 1800);
select public.send_quote('50000000-0000-0000-0000-000000000002');
insert into public.jobs (id, property_id, type, assignee_id, repair_request_id, due_on, status)
values ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'vendor_job',
        '00000000-0000-0000-0000-00000000000e', '40000000-0000-0000-0000-000000000002', current_date, 'in_progress');
select test.ok((select count(*) from public.approvals where subject_id = '50000000-0000-0000-0000-000000000002'
                and note like '%emergency limit%') = 1,
               'an urgent repair within the emergency limit starts and is recorded as approved');

-- ---------------------------------------------------------------------------
-- Flow 4: scheduled inspection
-- ---------------------------------------------------------------------------
select test.act_as('00000000-0000-0000-0000-00000000000f');
insert into public.jobs (id, property_id, type, assignee_id, due_on)
values ('60000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'quarterly_inspection',
        '00000000-0000-0000-0000-00000000000e', current_date - 1);
-- Keep this test to one item (later migrations add template items).
delete from public.checklist_items where job_id = '60000000-0000-0000-0000-000000000003';
insert into public.checklist_items (id, job_id, room, item) values
  ('70000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000003', 'Kitchen', 'Taps and sink');
select test.ok((select count(*) from public.overdue_jobs where id = '60000000-0000-0000-0000-000000000003') = 1,
               'a missed inspection shows as overdue');
select test.ok((select count(*) from public.renewals_due where id = '20000000-0000-0000-0000-000000000001') = 1,
               'an agreement ending within 60 days shows as due for renewal');

select test.act_as('00000000-0000-0000-0000-00000000000e');
update public.checklist_items set condition = 'ok' where id = '70000000-0000-0000-0000-000000000001';
select test.fails($$update public.jobs set status = 'done' where id = '60000000-0000-0000-0000-000000000003'$$,
                  'still need a condition or a photo', 'a checklist cannot be submitted with a required photo missing');
insert into public.photos (property_id, job_id, checklist_item_id, room, storage_path, taken_at, latitude, longitude)
values ('10000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000003',
        '70000000-0000-0000-0000-000000000001', 'Kitchen',
        '10000000-0000-0000-0000-000000000001/inspections/kitchen.jpg', now(), 23.0225, 72.5714);
update public.jobs set status = 'done' where id = '60000000-0000-0000-0000-000000000003';
select test.ok((select completed_at is not null from public.jobs where id = '60000000-0000-0000-0000-000000000003'),
               'a complete inspection closes');

-- ---------------------------------------------------------------------------
-- Flow 2: tenant placement
-- ---------------------------------------------------------------------------
select test.act_as('00000000-0000-0000-0000-00000000000d');
insert into public.applications (id, property_id, applicant_id, rent_offered_inr)
values ('80000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-00000000000d', 23000);

select test.act_as('00000000-0000-0000-0000-00000000000f');
update public.applications set status = 'shortlisted' where id = '80000000-0000-0000-0000-000000000001';
insert into public.screenings (application_id, kind, status) values
  ('80000000-0000-0000-0000-000000000001', 'id_check', 'pending');

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select count(*) from public.applications) = 0,
               'the owner cannot see an applicant whose ID check has not passed');
select test.fails($$select public.decide_application('80000000-0000-0000-0000-000000000001', 'approved')$$,
                  'not found', 'the owner cannot approve an unchecked applicant');

select test.act_as('00000000-0000-0000-0000-00000000000f');
update public.screenings set status = 'passed', checked_at = now()
 where application_id = '80000000-0000-0000-0000-000000000001';

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select count(*) from public.applications) = 1, 'the owner sees the applicant once the ID check passes');
select public.decide_application('80000000-0000-0000-0000-000000000001', 'approved');
select test.ok((select status from public.applications where id = '80000000-0000-0000-0000-000000000001') = 'approved',
               'the owner approves the tenant');

select test.act_as('00000000-0000-0000-0000-00000000000f');
insert into public.tenancies (id, property_id, tenant_id, application_id, rent_inr, start_on, end_on, agreement_signed_at)
values ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-00000000000d', '80000000-0000-0000-0000-000000000001', 23000,
        current_date + 45, current_date + 45 + 330, now());
select test.fails($$update public.tenancies set keys_handed_over_at = now() where id = '20000000-0000-0000-0000-000000000002'$$,
                  'police registration', 'keys cannot be handed over before police registration');
update public.tenancies set police_registered_at = now(), keys_handed_over_at = now(), status = 'active'
 where id = '20000000-0000-0000-0000-000000000002';
select test.ok(true, 'keys are handed over once the agreement is signed and police registration is recorded');

-- ---------------------------------------------------------------------------
-- Rent proof
-- ---------------------------------------------------------------------------
insert into public.rent_records (id, tenancy_id, period, due_on, amount_inr)
values ('90000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
        date_trunc('month', current_date)::date, date_trunc('month', current_date)::date + 4, 22000);
select test.act_as('00000000-0000-0000-0000-00000000000c');
update public.rent_records set payment_ref = 'UPI-123456', paid_on = current_date
 where id = '90000000-0000-0000-0000-000000000001';
select test.ok((select status from public.rent_records where id = '90000000-0000-0000-0000-000000000001') = 'proof_uploaded',
               'a tenant uploads proof of rent');
select test.fails($$update public.rent_records set amount_inr = 1 where id = '90000000-0000-0000-0000-000000000001'$$,
                  'only add proof', 'a tenant cannot change the rent amount');

\echo 'All database tests passed.'

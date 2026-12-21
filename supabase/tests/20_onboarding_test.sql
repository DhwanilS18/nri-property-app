-- Sprint 1 tests: owner onboarding, verification and job assignment.
-- Runs after 10_rules_test.sql and reuses its helpers and people.
\set ON_ERROR_STOP on
\set QUIET on

reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'newowner@example.com', '{"full_name":"New Owner"}'),
  ('00000000-0000-0000-0000-0000000000a2', null, '{"full_name":"Field Two"}');
update public.profiles set role = 'field' where id = '00000000-0000-0000-0000-0000000000a2';
set role authenticated;

-- O1: sign-up and verification ------------------------------------------------
select test.act_as('00000000-0000-0000-0000-0000000000a1');
select test.ok((select status from public.owner_verification) = 'documents_needed',
               'a new owner starts with documents needed');
update public.profiles set country = 'CA', time_zone = 'America/Toronto', pan_number = 'ABCDE1234F'
 where id = auth.uid();
select test.fails($$update public.profiles set pan_number = 'not-a-pan' where id = auth.uid()$$,
                  'check constraint', 'a PAN must look like ABCDE1234F');
insert into public.documents (profile_id, kind, storage_path) values
  (auth.uid(), 'id_proof', 'profile/00000000-0000-0000-0000-0000000000a1/passport.jpg'),
  (auth.uid(), 'pan', 'profile/00000000-0000-0000-0000-0000000000a1/pan.jpg');
select test.ok((select status = 'in_review' and profile_complete from public.owner_verification),
               'with ID and PAN uploaded the owner is in review');
select test.ok(public.can_see_storage_path('profile/00000000-0000-0000-0000-0000000000a1/pan.jpg'),
               'an owner can open their own ID files');
select test.fails($$select public.verify_owner(auth.uid(), true)$$,
                  'Only the office', 'an owner cannot verify themselves');
select test.fails($$update public.profiles set id_verified_at = now() where id = auth.uid()$$,
                  'Verification is set by the system', 'an owner cannot mark their ID as checked');

select test.act_as('00000000-0000-0000-0000-00000000000b');
select test.ok(not public.can_see_storage_path('profile/00000000-0000-0000-0000-0000000000a1/pan.jpg'),
               'another owner cannot open someone''s ID files');
select test.ok((select count(*) from public.owner_verification
                 where owner_id = '00000000-0000-0000-0000-0000000000a1') = 0,
               'another owner cannot see someone''s verification');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select test.ok((select count(*) from public.owner_verification where status = 'in_review') = 1,
               'the office sees owners waiting for review');
select test.fails($$select public.verify_owner('00000000-0000-0000-0000-0000000000a1', false, '')$$,
                  'Say what the owner needs to fix', 'sending documents back needs a reason');
select public.verify_owner('00000000-0000-0000-0000-0000000000a1', false, 'PAN photo is blurred');
select test.ok((select verification_note from public.owner_verification
                 where owner_id = '00000000-0000-0000-0000-0000000000a1') = 'PAN photo is blurred',
               'the owner sees why documents were sent back');
select public.verify_owner('00000000-0000-0000-0000-0000000000a1', true);
select test.ok((select status from public.owner_verification
                 where owner_id = '00000000-0000-0000-0000-0000000000a1') = 'verified',
               'the office verifies the owner');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select public.verify_owner('00000000-0000-0000-0000-0000000000a1', false, 'PAN photo is blurred');
select test.act_as('00000000-0000-0000-0000-0000000000a1');
insert into public.documents (profile_id, kind, storage_path)
values (auth.uid(), 'pan', 'profile/00000000-0000-0000-0000-0000000000a1/pan-2.jpg');
select test.ok((select status = 'in_review' and verification_note is null from public.owner_verification),
               'a new upload clears the office''s note and goes back into review');
select test.act_as('00000000-0000-0000-0000-00000000000f');
select public.verify_owner('00000000-0000-0000-0000-0000000000a1', true);

-- O2: add property --------------------------------------------------------------
select test.act_as('00000000-0000-0000-0000-0000000000a1');
insert into public.properties (id, owner_id, address_line, area, property_type, bedrooms, size_sqft, plan)
values ('10000000-0000-0000-0000-0000000000a1', auth.uid(), 'C-1101, Iscon Platinum', 'Bopal',
        'apartment', 3, 1650, 'rent_and_manage');
insert into public.photos (property_id, phase, room, storage_path, taken_at)
values ('10000000-0000-0000-0000-0000000000a1', 'general', 'Living room',
        '10000000-0000-0000-0000-0000000000a1/owner/living.jpg', now());
insert into public.keys (property_id, label, holder_name)
values ('10000000-0000-0000-0000-0000000000a1', 'Main door set 1', 'Uncle in Navrangpura');
insert into public.documents (property_id, kind, storage_path)
values ('10000000-0000-0000-0000-0000000000a1', 'property_paper',
        '10000000-0000-0000-0000-0000000000a1/docs/sale-deed.pdf');
select test.ok(true, 'an owner adds a property with photos, keys and papers');
select test.fails($$insert into public.properties (owner_id, address_line, status)
                    values (auth.uid(), 'x', 'rented')$$,
                  'starts in onboarding', 'an owner cannot add a property as already rented');
select test.fails($$insert into public.photos (property_id, storage_path, taken_at)
                    values ('10000000-0000-0000-0000-000000000001', 'x.jpg', now())$$,
                  'row-level security', 'an owner cannot add photos to someone else''s property');

-- A7: job assignment -------------------------------------------------------------
select test.fails($$select public.assign_manager('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000e')$$,
                  'Only the office', 'an owner cannot pick their own manager');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select test.fails($$select public.assign_manager('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000b')$$,
                  'must be a field manager', 'only a field manager can manage a property');
select public.assign_manager('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000e');
select test.ok((select count(*) from public.jobs where property_id = '10000000-0000-0000-0000-0000000000a1'
                 and type = 'onboarding_inspection' and assignee_id = '00000000-0000-0000-0000-00000000000e') = 1,
               'assigning a manager books the onboarding inspection');
select test.ok((select count(*) from public.checklist_items ci join public.jobs j on j.id = ci.job_id
                 where j.property_id = '10000000-0000-0000-0000-0000000000a1') = 10,
               'the inspection gets the onboarding checklist');

select public.assign_manager('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2');
select test.ok((select count(*) from public.jobs where property_id = '10000000-0000-0000-0000-0000000000a1'
                 and type = 'onboarding_inspection') = 1
               and (select assignee_id from public.jobs where property_id = '10000000-0000-0000-0000-0000000000a1'
                     and type = 'onboarding_inspection') = '00000000-0000-0000-0000-0000000000a2',
               'changing the manager moves the inspection instead of booking a second one');
select test.ok((select homes from public.field_workload where id = '00000000-0000-0000-0000-0000000000a2') = 1,
               'the office sees each field manager''s workload');

select test.act_as('00000000-0000-0000-0000-0000000000a2');
select test.ok((select count(*) from public.properties where id = '10000000-0000-0000-0000-0000000000a1') = 1,
               'the new manager sees the property');
select test.act_as('00000000-0000-0000-0000-00000000000e');
select test.ok((select count(*) from public.jobs where property_id = '10000000-0000-0000-0000-0000000000a1') = 0,
               'the old manager no longer sees its jobs');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select public.assign_job((select id from public.jobs where property_id = '10000000-0000-0000-0000-0000000000a1'
                           and type = 'onboarding_inspection'), '00000000-0000-0000-0000-00000000000e');
select test.ok((select assignee_id from public.jobs where property_id = '10000000-0000-0000-0000-0000000000a1'
                 and type = 'onboarding_inspection') = '00000000-0000-0000-0000-00000000000e',
               'the office can hand a single job to another field manager');

\echo 'Onboarding tests passed.'

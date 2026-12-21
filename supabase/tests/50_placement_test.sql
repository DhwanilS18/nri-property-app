-- Sprint 4 tests: invites, shortlist, agreements, signatures, compliance.
\set ON_ERROR_STOP on
\set QUIET on

reset role;
insert into auth.users (id, phone, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', '+919800000011', '{"full_name":"Priya Applicant","role":"tenant"}');
set role authenticated;

-- New Owner's Bopal flat (...a1) is managed by Field One (...e) after 20_onboarding_test.
select test.act_as('00000000-0000-0000-0000-00000000000e');
insert into public.tenant_invites (code, property_id, phone, name)
values ('PRIYA001', '10000000-0000-0000-0000-0000000000a1', '+919800000011', 'Priya');

select test.act_as('00000000-0000-0000-0000-0000000000a1');
select test.fails($$select public.accept_invite('PRIYA001')$$, 'tenant app', 'an owner cannot use a tenant invite');

select test.act_as('00000000-0000-0000-0000-0000000000c1');
select test.fails($$select public.accept_invite('NOPE0000')$$, 'not valid', 'a wrong code is refused');
select public.accept_invite('priya001');
select public.accept_invite('PRIYA001');
select test.ok((select count(*) from public.applications where applicant_id = auth.uid()) = 1,
               'accepting an invite opens one application, even if tapped twice');
update public.applications set occupation = 'Software engineer', employer = 'Acme', monthly_income_inr = 150000,
       household_size = 2, rent_offered_inr = 32000, submitted_at = now()
 where applicant_id = auth.uid();
select test.fails($$update public.applications set status = 'approved' where applicant_id = auth.uid()$$,
                  'Only the office', 'an applicant cannot approve themselves');
insert into public.documents (profile_id, kind, storage_path)
values (auth.uid(), 'id_proof', 'profile/00000000-0000-0000-0000-0000000000c1/aadhaar.jpg');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select test.fails($$select public.shortlist_application((select id from public.applications
                    where applicant_id = '00000000-0000-0000-0000-0000000000c1'))$$,
                  'ID check has not passed', 'the office cannot shortlist before the ID check passes');
insert into public.screenings (application_id, kind, status, summary, checked_at)
select id, 'id_check', 'passed', 'Aadhaar verified', now() from public.applications
 where applicant_id = '00000000-0000-0000-0000-0000000000c1';
insert into public.screenings (application_id, kind, status, summary, checked_at)
select id, 'background_check', 'passed', 'No records found; employment confirmed', now() from public.applications
 where applicant_id = '00000000-0000-0000-0000-0000000000c1';
select public.shortlist_application((select id from public.applications
                                     where applicant_id = '00000000-0000-0000-0000-0000000000c1'));

select test.act_as('00000000-0000-0000-0000-0000000000a1');
select test.ok((select applicant_name || ' / ' || background_summary from public.shortlist)
               = 'Priya Applicant / No records found; employment confirmed',
               'the owner sees the shortlisted tenant with screening results');
select test.ok((select count(*) from public.notifications where kind = 'tenant_shortlisted') = 1,
               'the owner is told a tenant is waiting for approval');
select test.ok((select count(*) from public.documents where profile_id = '00000000-0000-0000-0000-0000000000c1') = 0,
               'the owner does not see the applicant''s ID documents');
select public.decide_application((select application_id from public.shortlist), 'approved', 'Looks good');

-- Office drafts the tenancy and the agreement; both sides sign.
select test.act_as('00000000-0000-0000-0000-00000000000f');
select public.create_tenancy((select id from public.applications where applicant_id = '00000000-0000-0000-0000-0000000000c1'),
                             32000, 64000, current_date + 10);
select test.ok((select end_on - start_on from public.tenancies where tenant_id = '00000000-0000-0000-0000-0000000000c1')
               between 333 and 336, 'an 11-month agreement is drafted');
insert into public.documents (id, property_id, tenancy_id, kind, title, storage_path)
select '72000000-0000-0000-0000-000000000001', property_id, id, 'rent_agreement', 'Rent agreement',
       property_id || '/agreements/priya.pdf'
  from public.tenancies where tenant_id = '00000000-0000-0000-0000-0000000000c1';
select public.request_signatures('72000000-0000-0000-0000-000000000001',
  array['00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1']::uuid[]);

select test.ok((select missing from public.compliance where tenant_id = '00000000-0000-0000-0000-0000000000c1')
               = array['agreement', 'stamp_duty', 'police_registration'],
               'the compliance tracker lists what is missing');

select test.act_as('00000000-0000-0000-0000-0000000000c1');
select test.ok((select count(*) from public.signatures where status = 'pending') = 1, 'the tenant sees their signature request');
select test.ok((select count(*) from public.documents where id = '72000000-0000-0000-0000-000000000001') = 1,
               'the tenant can open the agreement');
select test.fails($$select public.record_signature('72000000-0000-0000-0000-000000000001', auth.uid(), 'esign')$$,
                  'recorded by the e-sign service', 'people cannot mark themselves as signed');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select public.record_signature('72000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'aadhaar_esign', 'LG-123');
select test.ok((select agreement_signed_at is null from public.tenancies where tenant_id = '00000000-0000-0000-0000-0000000000c1'),
               'one signature is not enough');
select public.record_signature('72000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'aadhaar_esign', 'LG-124');
select test.ok((select agreement_signed_at is not null and status = 'signed' from public.tenancies
                 where tenant_id = '00000000-0000-0000-0000-0000000000c1'),
               'when both sign, the tenancy is marked signed');
update public.tenancies set stamp_duty_inr = 500, stamp_paid_at = now(), police_registered_at = now()
 where tenant_id = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select cardinality(missing) from public.compliance where tenant_id = '00000000-0000-0000-0000-0000000000c1') = 0,
               'with stamp duty and police registration recorded nothing is missing');

\echo 'Placement tests passed.'

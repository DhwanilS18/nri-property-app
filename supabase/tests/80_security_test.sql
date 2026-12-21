-- Security pass tests: storage privacy between owner and tenant, and what
-- signed-out visitors can call.
\set ON_ERROR_STOP on
\set QUIET on

-- Files in home …001's folder: the owner's tax paper (from 60_money_test.sql),
-- the tenant's rent receipt and an inspection photo.
insert into storage.objects (bucket_id, name, owner) values
  ('documents', '10000000-0000-0000-0000-000000000001/tax/form16a.pdf', '00000000-0000-0000-0000-00000000000a'),
  ('documents', '10000000-0000-0000-0000-000000000001/rent/receipt.jpg', '00000000-0000-0000-0000-00000000000c'),
  ('documents', '10000000-0000-0000-0000-000000000001/rent/not-yet-recorded.jpg', '00000000-0000-0000-0000-00000000000c'),
  ('photos', '10000000-0000-0000-0000-000000000001/inspections/x.jpg', '00000000-0000-0000-0000-00000000000e');

set role authenticated;

select test.act_as('00000000-0000-0000-0000-00000000000c');
select test.ok((select count(*) from storage.objects where name like '%/tax/%') = 0,
               'a tenant cannot read the owner''s tax papers in the home''s folder');
select test.ok((select count(*) from storage.objects where name like '%/rent/receipt.jpg') = 1,
               'a tenant can read their own rent receipt');
select test.ok((select count(*) from storage.objects where name like '%not-yet-recorded%') = 1,
               'a tenant sees a file they just uploaded');
select test.ok((select count(*) from storage.objects where bucket_id = 'photos') = 1,
               'a tenant can see photos of their home');

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select count(*) from storage.objects where bucket_id = 'documents' and name like '10000000-0000-0000-0000-000000000001/%') = 2,
               'the owner reads the papers and receipts on record for their home');

select test.act_as('00000000-0000-0000-0000-00000000000b');
select test.ok((select count(*) from storage.objects) = 0, 'another owner reads none of it');

reset role;
select test.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                            where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')),
               'signed-out visitors cannot call any function');
set role authenticated;
select test.act_as('00000000-0000-0000-0000-00000000000f');
select test.fails($$select public.notify('00000000-0000-0000-0000-00000000000a', null, 'x', 'x', 'x', null)$$,
                  'permission denied', 'nobody can write to the outbox directly, not even the office');

\echo 'Security tests passed.'

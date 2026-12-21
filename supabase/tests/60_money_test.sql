-- Sprint 5 tests: rent reminders and proof, invoices, the monthly statement
-- and the document vault.
\set ON_ERROR_STOP on
\set QUIET on

-- Start from a clean month (10_rules_test.sql left a sample record).
delete from public.rent_records;
delete from public.notifications where kind like 'rent%';
set role authenticated;

-- Tenant One (…c) rents property …001 from Owner One (…a) at ₹22,000, due on the 5th.
-- Field One (…e) manages it; Office One (…f) runs the office.
create temp table m as select date_trunc('month', current_date)::date as start;
grant select on m to authenticated;

select test.act_as('00000000-0000-0000-0000-00000000000c');
select test.fails($$select public.run_rent_cycle()$$, 'Only the office', 'tenants cannot run the rent cycle');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select public.run_rent_cycle((select start from m));
select test.ok((select count(*) from public.rent_records rr
                 where rr.tenancy_id = '20000000-0000-0000-0000-000000000001' and rr.period = (select start from m)
                   and rr.due_on = (select start from m) + 4 and rr.amount_inr = 22000) = 1,
               'this month''s rent is created, due on the 5th');
select test.ok((select count(*) from public.rent_records
                 where tenancy_id = '20000000-0000-0000-0000-000000000002') = 0,
               'a tenancy that starts later gets no rent yet');
select public.run_rent_cycle((select start from m));
select test.ok((select count(*) from public.rent_records) = 1, 'running the cycle twice creates nothing twice');
select test.ok((select count(*) from public.notifications where kind = 'rent_reminder') = 0,
               'no reminder four days ahead');

select public.run_rent_cycle((select start from m) + 2);
select public.run_rent_cycle((select start from m) + 3);
select test.act_as('00000000-0000-0000-0000-00000000000c');
select test.ok((select count(*) from public.notifications where kind = 'rent_reminder') = 1,
               'the tenant is reminded once, a few days before the due date');

-- Late after the due date: tenant, manager and owner all hear.
select test.act_as('00000000-0000-0000-0000-00000000000f');
select public.run_rent_cycle((select start from m) + 5);
select test.ok((select status from public.rent_records) = 'late', 'unpaid rent turns late after the due date');
select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select count(*) from public.notifications where kind = 'rent_late') = 1, 'the owner hears rent is late');
select test.act_as('00000000-0000-0000-0000-00000000000e');
select test.ok((select count(*) from public.notifications where kind = 'rent_late') = 1, 'the manager hears rent is late');

-- The tenant uploads proof and the TDS they deducted.
select test.act_as('00000000-0000-0000-0000-00000000000c');
select test.fails($$update public.rent_records set amount_inr = 1000$$, 'only add proof', 'tenants cannot change the rent');
select test.fails($$update public.rent_records set status = 'confirmed'$$, 'only add proof', 'tenants cannot confirm their own rent');
select test.fails($$update public.rent_records set tds_inr = 30000, payment_ref = 'UPI-1'$$, 'TDS must be',
                  'TDS cannot be more than the rent');
insert into public.documents (id, property_id, tenancy_id, kind, title, storage_path) values
  ('73000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000001', 'payment_proof', 'Rent receipt',
   '10000000-0000-0000-0000-000000000001/rent/receipt.jpg');
update public.rent_records set payment_ref = 'UPI-4567', tds_inr = 6864,
       proof_document_id = '73000000-0000-0000-0000-000000000001';
select test.ok((select status = 'proof_uploaded' and paid_on = current_date from public.rent_records),
               'adding proof marks the rent as proof uploaded');

select test.act_as('00000000-0000-0000-0000-00000000000e');
select test.ok((select count(*) from public.notifications where kind = 'rent_proof') = 1,
               'the manager is asked to check the proof');
select test.ok((select proof_path from public.rent_board) like '%/rent/receipt.jpg',
               'the rent board shows the proof');

select test.act_as('00000000-0000-0000-0000-00000000000f');
update public.rent_records set status = 'confirmed';
select test.ok((select confirmed_by = '00000000-0000-0000-0000-00000000000f' from public.rent_records),
               'the office confirms the rent');
select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select body from public.notifications where kind = 'rent_confirmed')
               = '₹15,136 paid on ' || to_char(current_date, 'DD Mon') || ', with ₹6,864 TDS deducted.',
               'the owner is told what arrived and how much TDS was deducted');
select test.act_as('00000000-0000-0000-0000-00000000000c');
select test.fails($$update public.rent_records set payment_ref = 'changed'$$, 'only add proof',
                  'confirmed rent cannot be changed by the tenant');

-- Invoices: drafts for every home, issued with a number, then frozen.
select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.fails($$select public.generate_fee_invoices()$$, 'Only the office', 'owners cannot make invoices');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select test.ok(public.generate_fee_invoices(current_date) >= 3, 'fee invoices are drafted');
select test.ok(public.generate_fee_invoices(current_date) = 0, 'drafting twice makes nothing twice');
select test.ok((select amount_inr = 1980 and gst_inr = 356.40 and status = 'draft' from public.invoices
                 where kind = 'management_fee' and property_id = '10000000-0000-0000-0000-000000000001'),
               'the management fee is 9% of rent plus 18% GST');
select test.ok((select amount_inr = 1999 and owner_id = '00000000-0000-0000-0000-00000000000b' from public.invoices
                 where kind = 'home_care_fee' and property_id = '10000000-0000-0000-0000-000000000002'),
               'an empty home on Home Care gets the Home Care fee');
select test.ok((select count(*) from public.invoices i join public.quotes q on q.id = i.source_quote_id
                 where i.kind = 'repair_coordination' and i.amount_inr = round(q.total_inr * 0.10, 2)) >= 1,
               'approved repairs get a 10% coordination fee');

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select count(*) from public.invoices where status = 'draft') = 0, 'owners do not see drafts');

select test.act_as('00000000-0000-0000-0000-00000000000f');
select test.fails($$update public.invoices set status = 'issued' where kind = 'management_fee'$$, 'issue_invoice',
                  'invoices are only issued through issue_invoice');
select public.issue_invoice(id) from public.invoices where kind = 'management_fee';
select test.ok((select number ~ '^INV-\d{4}-\d{5}$' and issued_on = current_date from public.invoices
                 where kind = 'management_fee'), 'an issued invoice gets a number');
select test.fails($$update public.invoices set amount_inr = 1 where kind = 'management_fee'$$, 'cannot be changed',
                  'an issued invoice is frozen');
select test.fails($$select public.issue_invoice(id) from public.invoices where kind = 'management_fee'$$, 'already issued',
                  'an invoice cannot be issued twice');
update public.invoices set status = 'paid' where kind = 'management_fee';
select test.ok((select paid_on = current_date from public.invoices where kind = 'management_fee'),
               'marking it paid records the date');

select test.act_as('00000000-0000-0000-0000-00000000000a');
select test.ok((select count(*) from public.notifications where kind = 'invoice_issued') = 1,
               'the owner gets the invoice');
select test.ok((select count(*) from public.invoices) = 1, 'the owner sees only their issued invoices');

-- The monthly statement adds it all up for the owner.
select test.ok((select sum(amount_inr) from public.monthly_statement('10000000-0000-0000-0000-000000000001', current_date)
                 where kind in ('rent', 'tds', 'fee')) = 22000 - 6864 - 1980 - 356.40,
               'the statement shows rent, TDS and our fee');
select test.ok((select count(*) from public.monthly_statement('10000000-0000-0000-0000-000000000001', current_date)
                 where kind = 'repair') >= 1,
               'the statement shows approved repairs');
select test.ok((select count(*) from public.monthly_statement('10000000-0000-0000-0000-000000000002', current_date)) = 0,
               'an owner cannot read another owner''s statement');

-- The document vault: the receipt shows; ID documents do not.
select test.ok((select count(*) from public.vault where kind = 'payment_proof'
                 and home_id = '10000000-0000-0000-0000-000000000001') = 1,
               'the owner finds the rent receipt in the vault');
insert into public.documents (property_id, kind, title, storage_path) values
  ('10000000-0000-0000-0000-000000000001', 'tax', 'Form 16A FY 2026-27',
   '10000000-0000-0000-0000-000000000001/tax/form16a.pdf');
select test.ok((select count(*) from public.vault where kind = 'tax') = 1, 'the owner can add tax papers');
select test.ok((select count(*) from public.vault where kind in ('id_proof', 'pan')) = 0,
               'ID documents stay out of the vault');

\echo 'Money tests passed.'

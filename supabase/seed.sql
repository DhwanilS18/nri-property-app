-- Demo data for a local or test Supabase project (loaded by `supabase db reset`).
-- Never load this into the live project.
--
-- Sign in with these numbers after adding them as test phone numbers with a
-- fixed code in Supabase Auth (Authentication > Providers > Phone > Test OTP):
--   Owner (lives in Toronto) +14165550101   Owner app
--   Tenant                   +919000000002  Tenant app
--   Field manager            +919000000003  Field app
--   Office (admin)           +919000000004  Office app
-- Every phone here is fictional.

insert into auth.users (id, instance_id, aud, role, phone, phone_confirmed_at, raw_user_meta_data, created_at, updated_at) values
  ('d0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   '14165550101', now(), '{"full_name":"Priya Mehta (demo)","country":"CA","time_zone":"America/Toronto"}', now(), now()),
  ('d0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   '919000000002', now(), '{"full_name":"Rahul Desai (demo)","role":"tenant"}', now(), now()),
  ('d0000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   '919000000003', now(), '{"full_name":"Kiran Shah (demo field manager)"}', now(), now()),
  ('d0000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   '919000000004', now(), '{"full_name":"Office Admin (demo)"}', now(), now());

update public.profiles set role = 'field' where id = 'd0000000-0000-0000-0000-000000000003';
update public.profiles set role = 'admin' where id = 'd0000000-0000-0000-0000-000000000004';
update public.profiles set id_verified_at = now(), pan_verified_at = now(), pan_number = 'ABCDE1234F' where id = 'd0000000-0000-0000-0000-000000000001';

-- Three homes: rented, listed, and just added.
insert into public.properties (id, owner_id, manager_id, title, address_line, area, pincode, property_type, bedrooms,
                               size_sqft, plan, status, emergency_limit_inr, management_signed_at) values
  ('d1000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000003',
   'Satellite 3BHK', 'B-402, Demo Heights, Satellite Road', 'Satellite', '380015', 'apartment', 3, 1650,
   'rent_and_manage', 'rented', 5000, now() - interval '200 days'),
  ('d1000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000003',
   'Bopal 2BHK', '17 Demo Residency, Bopal', 'Bopal', '380058', 'apartment', 2, 1100,
   'rent_and_manage', 'listed', 0, now() - interval '20 days'),
  ('d1000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000001', null,
   'Thaltej bungalow', '5 Demo Park, Thaltej', 'Thaltej', '380054', 'independent_house', 4, 3200,
   'home_care', 'onboarding', 0, null);

insert into public.tenancies (id, property_id, tenant_id, status, rent_inr, deposit_inr, start_on, end_on,
                              agreement_signed_at, police_registered_at, keys_handed_over_at, stamp_duty_inr, stamp_paid_at) values
  ('d2000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000002',
   'active', 24000, 48000, current_date - 180, current_date + 150,
   now() - interval '185 days', now() - interval '182 days', now() - interval '180 days', 600, now() - interval '185 days');

-- This month's rent, due on the 5th.
insert into public.rent_records (tenancy_id, period, due_on, amount_inr)
values ('d2000000-0000-0000-0000-000000000001', date_trunc('month', current_date)::date,
        date_trunc('month', current_date)::date + 4, 24000);

-- A vendor, the rate card, and a leak with a quote waiting for the owner.
insert into public.vendors (id, name, trade, phone, rating) values
  ('d3000000-0000-0000-0000-000000000001', 'Demo Plumbing Works', 'plumber', '+919000000010', 4.6);
insert into public.rate_card (trade, item, rate_inr) values
  ('plumber', 'Replace tap cartridge', 650),
  ('plumber', 'Fix leaking waste pipe', 900),
  ('electrician', 'Replace ceiling fan regulator', 450)
on conflict (trade, item) do nothing;
insert into public.repair_requests (id, property_id, tenancy_id, reported_by, source, category, description, urgent) values
  ('d4000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000002', 'tenant', 'plumbing', 'Kitchen sink waste pipe is leaking under the cabinet.', false);
insert into public.quotes (id, repair_request_id, property_id, vendor_id, created_by, note) values
  ('d5000000-0000-0000-0000-000000000001', 'd4000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001',
   'd3000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000003', 'Pipe joint has cracked; replace it.');
insert into public.quote_lines (quote_id, description, quantity, unit_rate_inr) values
  ('d5000000-0000-0000-0000-000000000001', 'Fix leaking waste pipe', 1, 900),
  ('d5000000-0000-0000-0000-000000000001', 'Replace tap cartridge', 1, 650);
select public.send_quote('d5000000-0000-0000-0000-000000000001');

-- The next quarterly inspection, and a listing with a lead for the empty home.
insert into public.jobs (property_id, tenancy_id, type, assignee_id, due_on) values
  ('d1000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001', 'quarterly_inspection',
   'd0000000-0000-0000-0000-000000000003', current_date + 7);
update public.properties set listed_at = now() - interval '12 days' where id = 'd1000000-0000-0000-0000-000000000002';
insert into public.listings (property_id, portal, rent_asked_inr, listed_on, created_by) values
  ('d1000000-0000-0000-0000-000000000002', 'NoBroker', 18000, current_date - 12, 'd0000000-0000-0000-0000-000000000004');
insert into public.leads (property_id, name, phone, source, created_by) values
  ('d1000000-0000-0000-0000-000000000002', 'Demo Lead', '+919000000020', 'NoBroker', 'd0000000-0000-0000-0000-000000000004');

-- A message from the manager.
insert into public.messages (owner_id, property_id, sender_id, body) values
  ('d0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000003',
   'Hello Priya, I am Kiran, your manager for both homes. The quarterly inspection is next week; I will send the report the same day.');

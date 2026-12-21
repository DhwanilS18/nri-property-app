-- NRI property app: core schema.
-- Every app (owner, tenant, field, office) reads and writes these tables.
-- Row-level security (next migration) decides who sees which row.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('owner', 'tenant', 'field', 'office', 'admin');
create type public.property_type as enum ('apartment', 'independent_house', 'villa', 'row_house', 'other');
create type public.property_status as enum ('onboarding', 'vacant', 'listed', 'rented', 'offboarded');
create type public.plan_type as enum ('rent_and_manage', 'home_care');
create type public.document_kind as enum (
  'id_proof', 'pan', 'management_agreement', 'authority_letter', 'rent_agreement',
  'police_registration', 'invoice', 'tax', 'payment_proof', 'property_paper', 'other'
);
create type public.application_status as enum ('applied', 'screening', 'shortlisted', 'approved', 'rejected', 'withdrawn');
create type public.screening_kind as enum ('id_check', 'background_check');
create type public.screening_status as enum ('pending', 'passed', 'failed');
create type public.tenancy_status as enum ('draft', 'signed', 'active', 'notice', 'ended');
create type public.job_type as enum (
  'onboarding_inspection', 'quarterly_inspection', 'vacant_inspection',
  'move_in', 'move_out', 'showing', 'vendor_job'
);
create type public.job_status as enum ('scheduled', 'in_progress', 'done', 'cancelled');
create type public.item_condition as enum ('ok', 'issue', 'not_applicable');
create type public.photo_phase as enum ('general', 'before', 'after');
create type public.repair_source as enum ('tenant', 'inspection', 'owner', 'office');
create type public.repair_status as enum (
  'reported', 'quoting', 'awaiting_approval', 'approved', 'declined', 'in_progress', 'done', 'cancelled'
);
create type public.quote_status as enum ('draft', 'sent', 'approved', 'declined', 'question', 'cancelled');
create type public.approval_subject as enum ('quote', 'application', 'deduction');
create type public.approval_decision as enum ('approved', 'declined', 'question');
create type public.rent_status as enum ('due', 'proof_uploaded', 'confirmed', 'late');
create type public.invoice_kind as enum ('management_fee', 'home_care_fee', 'repair_coordination', 'add_on');
create type public.invoice_status as enum ('draft', 'issued', 'paid', 'void');

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'owner',
  full_name text,
  phone text,
  email text,
  country text,                       -- ISO 3166 alpha-2, e.g. 'US', 'GB', 'AE'
  time_zone text,                     -- IANA name, e.g. 'America/Toronto'
  id_verified_at timestamptz,         -- Setu ID check passed
  pan_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Properties and documents
-- ---------------------------------------------------------------------------
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id),
  manager_id uuid references public.profiles (id),        -- named field manager
  title text,                                              -- e.g. 'Satellite 3BHK'
  address_line text not null,
  area text,                                               -- e.g. 'Satellite', 'Bopal'
  city text not null default 'Ahmedabad',
  pincode text,
  latitude double precision,
  longitude double precision,
  property_type public.property_type not null default 'apartment',
  bedrooms smallint,
  size_sqft integer,
  society_name text,
  society_contacts jsonb not null default '[]'::jsonb,     -- [{name, role, phone}]
  bills jsonb not null default '[]'::jsonb,                -- [{kind, account_no, provider}]
  plan public.plan_type,
  emergency_limit_inr numeric(12, 2) not null default 0,   -- O6: pre-approved urgent repairs
  status public.property_status not null default 'onboarding',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.properties (owner_id);
create index on public.properties (manager_id);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties (id) on delete cascade,
  tenancy_id uuid,                                         -- fk added after tenancies
  profile_id uuid references public.profiles (id),         -- for personal ID documents
  kind public.document_kind not null,
  title text,
  storage_path text not null,                              -- path in the 'documents' bucket
  uploaded_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);
create index on public.documents (property_id);

-- ---------------------------------------------------------------------------
-- Tenant placement
-- ---------------------------------------------------------------------------
create table public.applications (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  applicant_id uuid not null references public.profiles (id),
  status public.application_status not null default 'applied',
  rent_offered_inr numeric(12, 2),
  move_in_on date,
  occupation text,
  household_size smallint,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.applications (property_id);

create table public.screenings (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  kind public.screening_kind not null,
  status public.screening_status not null default 'pending',
  provider text,                                           -- 'setu', 'ongrid'
  provider_ref text,
  summary text,                                            -- what the owner sees
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (application_id, kind)
);

create table public.tenancies (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  tenant_id uuid not null references public.profiles (id),
  application_id uuid references public.applications (id),
  status public.tenancy_status not null default 'draft',
  rent_inr numeric(12, 2) not null,
  deposit_inr numeric(12, 2) not null default 0,
  rent_due_day smallint not null default 5 check (rent_due_day between 1 and 28),
  start_on date not null,
  end_on date not null,
  agreement_signed_at timestamptz,
  police_registered_at timestamptz,
  keys_handed_over_at timestamptz,
  notice_given_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_on > start_on)
);
create index on public.tenancies (property_id);
create index on public.tenancies (tenant_id);

alter table public.documents
  add constraint documents_tenancy_fk foreign key (tenancy_id) references public.tenancies (id) on delete cascade;

-- ---------------------------------------------------------------------------
-- Field work: jobs, checklists, photos, keys
-- ---------------------------------------------------------------------------
create table public.repair_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  tenancy_id uuid references public.tenancies (id),
  reported_by uuid not null default auth.uid() references public.profiles (id),
  source public.repair_source not null default 'tenant',
  category text not null,                                  -- plumbing, electrical, ...
  description text not null,
  urgent boolean not null default false,
  status public.repair_status not null default 'reported',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.repair_requests (property_id);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  type public.job_type not null,
  status public.job_status not null default 'scheduled',
  assignee_id uuid references public.profiles (id),        -- field manager
  repair_request_id uuid references public.repair_requests (id),
  tenancy_id uuid references public.tenancies (id),
  vendor_id uuid,                                          -- fk added after vendors
  due_on date not null,
  scheduled_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (type <> 'vendor_job' or repair_request_id is not null)
);
create index on public.jobs (assignee_id, status);
create index on public.jobs (property_id);

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  position smallint not null default 0,
  room text not null,                                      -- 'Kitchen', 'Bedroom 1'
  item text not null,                                      -- 'Taps and sink'
  photo_required boolean not null default true,
  condition public.item_condition,
  note text,
  created_at timestamptz not null default now()
);
create index on public.checklist_items (job_id);

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete cascade,
  checklist_item_id uuid references public.checklist_items (id) on delete cascade,
  repair_request_id uuid references public.repair_requests (id) on delete cascade,
  phase public.photo_phase not null default 'general',
  room text,
  storage_path text not null,                              -- path in the 'photos' bucket
  is_video boolean not null default false,
  taken_at timestamptz not null,                           -- device clock at capture
  latitude double precision,                               -- GPS at capture
  longitude double precision,
  uploaded_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);
create index on public.photos (job_id);
create index on public.photos (repair_request_id);

create table public.keys (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  label text not null,                                     -- 'Main door set 1'
  holder_id uuid references public.profiles (id),
  holder_name text,                                        -- for people without an account
  held_since timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.key_events (
  id uuid primary key default gen_random_uuid(),
  key_id uuid not null references public.keys (id) on delete cascade,
  from_holder text,
  to_holder text not null,
  recorded_by uuid not null default auth.uid() references public.profiles (id),
  recorded_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Vendors, quotes, approvals
-- ---------------------------------------------------------------------------
create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  trade text not null,                                     -- plumber, electrician, painter
  phone text not null,                                     -- WhatsApp number
  rating numeric(2, 1) check (rating between 0 and 5),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.jobs
  add constraint jobs_vendor_fk foreign key (vendor_id) references public.vendors (id);

create table public.rate_card (
  id uuid primary key default gen_random_uuid(),
  trade text not null,
  item text not null,                                      -- 'Replace tap washer'
  unit text not null default 'job',
  rate_inr numeric(12, 2) not null check (rate_inr >= 0),
  active boolean not null default true,
  unique (trade, item)
);

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  vendor_id uuid references public.vendors (id),
  status public.quote_status not null default 'draft',
  total_inr numeric(12, 2) not null default 0,
  note text,
  created_by uuid not null default auth.uid() references public.profiles (id),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.quotes (property_id, status);

create table public.quote_lines (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes (id) on delete cascade,
  rate_card_id uuid references public.rate_card (id),
  description text not null,
  quantity numeric(10, 2) not null default 1 check (quantity > 0),
  unit_rate_inr numeric(12, 2) not null check (unit_rate_inr >= 0),
  amount_inr numeric(12, 2) generated always as (round(quantity * unit_rate_inr, 2)) stored
);

-- Every decision an owner makes. Rows are only ever added, never changed.
create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  subject_type public.approval_subject not null,
  subject_id uuid not null,
  decision public.approval_decision not null,
  amount_inr numeric(12, 2),
  note text,
  decided_by uuid not null default auth.uid() references public.profiles (id),
  decided_at timestamptz not null default now()
);
create index on public.approvals (subject_type, subject_id);

-- ---------------------------------------------------------------------------
-- Money and messages
-- ---------------------------------------------------------------------------
create table public.rent_records (
  id uuid primary key default gen_random_uuid(),
  tenancy_id uuid not null references public.tenancies (id) on delete cascade,
  period date not null,                                    -- first day of the month
  due_on date not null,
  amount_inr numeric(12, 2) not null,
  tds_inr numeric(12, 2) not null default 0,
  status public.rent_status not null default 'due',
  paid_on date,
  payment_ref text,                                        -- UPI or bank reference
  proof_document_id uuid references public.documents (id),
  created_at timestamptz not null default now(),
  unique (tenancy_id, period)
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  owner_id uuid not null references public.profiles (id),
  number text unique,
  kind public.invoice_kind not null,
  description text,
  amount_inr numeric(12, 2) not null,
  gst_inr numeric(12, 2) not null default 0,
  status public.invoice_status not null default 'draft',
  issued_on date,
  paid_on date,
  external_ref text,                                       -- Zoho Books id
  created_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id),  -- the conversation is per owner
  property_id uuid references public.properties (id),
  sender_id uuid not null default auth.uid() references public.profiles (id),
  body text,
  attachment_path text,
  created_at timestamptz not null default now(),
  check (body is not null or attachment_path is not null)
);
create index on public.messages (owner_id, created_at);

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'properties', 'applications', 'tenancies',
                           'repair_requests', 'jobs', 'quotes'] loop
    execute format('create trigger touch_updated_at before update on public.%I
                    for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

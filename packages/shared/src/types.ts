// Mirrors the enums and main tables in supabase/migrations.
// Replace with generated types (`supabase gen types typescript`) once the
// Supabase project exists; keep the names the same.

export type UserRole = 'owner' | 'tenant' | 'field' | 'office' | 'admin';
export type PropertyStatus = 'onboarding' | 'vacant' | 'listed' | 'rented' | 'offboarded';
export type PlanType = 'rent_and_manage' | 'home_care';
export type JobType =
  | 'onboarding_inspection'
  | 'quarterly_inspection'
  | 'vacant_inspection'
  | 'move_in'
  | 'move_out'
  | 'showing'
  | 'vendor_job';
export type JobStatus = 'scheduled' | 'in_progress' | 'done' | 'cancelled';
export type RepairStatus =
  | 'reported'
  | 'quoting'
  | 'awaiting_approval'
  | 'approved'
  | 'declined'
  | 'in_progress'
  | 'done'
  | 'cancelled';
export type QuoteStatus = 'draft' | 'sent' | 'approved' | 'declined' | 'question' | 'cancelled';
export type ApprovalDecision = 'approved' | 'declined' | 'question';

export interface Profile {
  id: string;
  role: UserRole;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  country: string | null;
  time_zone: string | null;
}

export interface Property {
  id: string;
  owner_id: string;
  manager_id: string | null;
  title: string | null;
  address_line: string;
  area: string | null;
  city: string;
  status: PropertyStatus;
  plan: PlanType | null;
  emergency_limit_inr: number;
}

export interface RepairRequest {
  id: string;
  property_id: string;
  category: string;
  description: string;
  urgent: boolean;
  status: RepairStatus;
  created_at: string;
}

export interface Quote {
  id: string;
  repair_request_id: string;
  property_id: string;
  status: QuoteStatus;
  total_inr: number;
  sent_at: string | null;
}

export interface Approval {
  id: string;
  subject_id: string;
  decision: ApprovalDecision;
  amount_inr: number | null;
  decided_by: string;
  decided_at: string;
}

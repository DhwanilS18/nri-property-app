export interface OwnerVerification {
  owner_id: string;
  full_name: string | null;
  profile_complete: boolean;
  id_uploaded: boolean;
  pan_uploaded: boolean;
  status: 'documents_needed' | 'in_review' | 'verified';
  verification_note: string | null;
}

export interface PropertyRow {
  id: string;
  title: string | null;
  address_line: string;
  area: string | null;
  city: string;
  pincode: string | null;
  property_type: string;
  bedrooms: number | null;
  size_sqft: number | null;
  society_name: string | null;
  plan: string | null;
  status: string;
  manager: { full_name: string | null; phone: string | null } | null;
}

export const STATUS_LABEL: Record<string, string> = {
  onboarding: 'Setting up',
  vacant: 'Vacant',
  listed: 'Looking for a tenant',
  rented: 'Rented',
  offboarded: 'Closed',
};

export const PLAN_LABEL: Record<string, string> = {
  rent_and_manage: 'Rent and Manage',
  home_care: 'Home Care',
};

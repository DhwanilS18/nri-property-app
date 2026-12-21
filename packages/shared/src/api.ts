import type { SupabaseClient } from '@supabase/supabase-js';
import type { Approval, ApprovalDecision, Profile, Quote } from './types';

export async function getMyProfile(db: SupabaseClient): Promise<Profile | null> {
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return null;
  const { data, error } = await db
    .from('profiles')
    .select('id, role, full_name, phone, email, country, time_zone')
    .eq('id', auth.user.id)
    .single();
  if (error) throw error;
  return data as Profile;
}

/** Field manager or office sends a draft quote to the owner. */
export async function sendQuote(db: SupabaseClient, quoteId: string): Promise<Quote> {
  const { data, error } = await db.rpc('send_quote', { p_quote: quoteId });
  if (error) throw error;
  return data as Quote;
}

/** Owner approves, declines or asks a question. A question needs a note. */
export async function decideQuote(
  db: SupabaseClient,
  quoteId: string,
  decision: ApprovalDecision,
  note?: string,
): Promise<Approval> {
  const { data, error } = await db.rpc('decide_quote', {
    p_quote: quoteId,
    p_decision: decision,
    p_note: note ?? null,
  });
  if (error) throw error;
  return data as Approval;
}

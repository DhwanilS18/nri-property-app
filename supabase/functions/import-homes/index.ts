// Loads the pilot homes (sprint 7): creates each owner's account if it does
// not exist yet, then adds their property in 'onboarding'. Safe to re-run:
// existing owners are found by email or phone, and a property with the same
// owner and address is skipped. Office and admin only.
//
// Body: { rows: Row[] }. Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2';

interface Row {
  owner_name: string;
  owner_email?: string;
  owner_phone?: string; // E.164, e.g. +14165550123
  country?: string;
  time_zone?: string;
  address_line: string;
  area?: string;
  pincode?: string;
  property_type?: string;
  bedrooms?: number | string;
  plan?: string;
}
interface Result {
  row: number;
  status: 'created' | 'skipped' | 'error';
  owner_id?: string;
  property_id?: string;
  message?: string;
}

const TYPES = ['apartment', 'independent_house', 'villa', 'row_house', 'other'];
const PLANS = ['rent_and_manage', 'home_care'];
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  // Who is calling? Only office staff and admins.
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: caller } = await admin.auth.getUser(jwt);
  if (!caller.user) return reply({ error: 'Sign in first' }, 401);
  const { data: me } = await admin.from('profiles').select('role').eq('id', caller.user.id).single();
  if (!me || !['office', 'admin'].includes(me.role)) return reply({ error: 'Only the office can import homes' }, 403);

  const { rows } = (await req.json()) as { rows: Row[] };
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500) return reply({ error: 'Send 1 to 500 rows' }, 400);

  const results: Result[] = [];
  for (const [i, r] of rows.entries()) {
    const n = i + 1;
    try {
      const email = r.owner_email?.trim().toLowerCase() || undefined;
      const phone = r.owner_phone?.replace(/[^\d+]/g, '') || undefined;
      if (!r.owner_name?.trim() || !r.address_line?.trim()) throw new Error('Owner name and address are needed');
      if (!email && !phone) throw new Error('Give the owner an email or a phone number');
      if (phone && !/^\+\d{8,15}$/.test(phone)) throw new Error('Write the phone with its country code, like +14165550123');
      if (r.property_type && !TYPES.includes(r.property_type)) throw new Error(`Type must be one of ${TYPES.join(', ')}`);
      if (r.plan && !PLANS.includes(r.plan)) throw new Error(`Plan must be one of ${PLANS.join(', ')}`);

      // Find or create the owner.
      let ownerId: string | undefined;
      const lookup = admin.from('profiles').select('id, role');
      const { data: found } = email ? await lookup.eq('email', email).maybeSingle() : await lookup.eq('phone', phone!).maybeSingle();
      if (found) {
        if (found.role !== 'owner') throw new Error('That email or phone belongs to someone who is not an owner');
        ownerId = found.id;
      } else {
        const { data: made, error } = await admin.auth.admin.createUser({
          email,
          phone,
          email_confirm: !!email,
          phone_confirm: !!phone,
          user_metadata: { full_name: r.owner_name.trim(), country: r.country?.trim().toUpperCase(), time_zone: r.time_zone?.trim() },
        });
        if (error) throw error;
        ownerId = made.user!.id;
      }

      const address = r.address_line.trim();
      const { data: existing } = await admin
        .from('properties')
        .select('id')
        .eq('owner_id', ownerId)
        .eq('address_line', address)
        .maybeSingle();
      if (existing) {
        results.push({ row: n, status: 'skipped', owner_id: ownerId, property_id: existing.id, message: 'Already loaded' });
        continue;
      }
      const { data: prop, error: perr } = await admin
        .from('properties')
        .insert({
          owner_id: ownerId,
          address_line: address,
          area: r.area?.trim() || null,
          pincode: r.pincode?.trim() || null,
          property_type: r.property_type || 'apartment',
          bedrooms: r.bedrooms ? Number(r.bedrooms) : null,
          plan: r.plan || null,
        })
        .select('id')
        .single();
      if (perr) throw perr;
      results.push({ row: n, status: 'created', owner_id: ownerId, property_id: prop.id });
    } catch (e) {
      results.push({ row: n, status: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }
  return reply({ results });
});

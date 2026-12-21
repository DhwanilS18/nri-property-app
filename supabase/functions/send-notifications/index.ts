// Sends the notification outbox as push notifications through Expo's push
// service. Runs every minute (pg_cron + pg_net, see README) once we go live.
// Rows whose recipient has no phone registered stay in-app only.
//
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (set by Supabase), and
// EXPO_ACCESS_TOKEN if push security is turned on in the Expo project.
import { createClient } from 'npm:@supabase/supabase-js@2';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const BATCH = 100; // Expo accepts up to 100 messages a request

interface Outbox {
  id: string;
  recipient_id: string;
  title: string;
  body: string;
  link: string | null;
}

Deno.serve(async (req) => {
  // Only the scheduler (which sends the service role key) may run this.
  const auth = req.headers.get('Authorization') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  if (auth !== `Bearer ${serviceKey}`) return new Response('Forbidden', { status: 403 });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

  const { data: rows, error } = await db
    .from('notifications')
    .select('id, recipient_id, title, body, link')
    .is('sent_at', null)
    .gte('created_at', since)
    .order('created_at')
    .limit(500);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const outbox = (rows ?? []) as Outbox[];
  if (outbox.length === 0) return Response.json({ sent: 0 });

  const recipients = [...new Set(outbox.map((n) => n.recipient_id))];
  const { data: tokens } = await db.from('push_tokens').select('profile_id, token').in('profile_id', recipients);
  const byPerson = new Map<string, string[]>();
  for (const t of tokens ?? []) byPerson.set(t.profile_id, [...(byPerson.get(t.profile_id) ?? []), t.token]);

  const messages: { to: string; title: string; body: string; data: { link: string | null; id: string }; sound: 'default' }[] = [];
  for (const n of outbox) {
    for (const to of byPerson.get(n.recipient_id) ?? []) {
      messages.push({ to, title: n.title, body: n.body, data: { link: n.link, id: n.id }, sound: 'default' });
    }
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const expoToken = Deno.env.get('EXPO_ACCESS_TOKEN');
  if (expoToken) headers.Authorization = `Bearer ${expoToken}`;

  const deadTokens: string[] = [];
  for (let i = 0; i < messages.length; i += BATCH) {
    const chunk = messages.slice(i, i + BATCH);
    const res = await fetch(EXPO_PUSH_URL, { method: 'POST', headers, body: JSON.stringify(chunk) });
    if (!res.ok) return Response.json({ error: `Expo push failed: ${res.status}` }, { status: 502 });
    const { data } = (await res.json()) as { data: { status: string; details?: { error?: string } }[] };
    data.forEach((ticket, k) => {
      if (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') deadTokens.push(chunk[k].to);
    });
  }

  // Phones that uninstalled the app: forget their tokens.
  if (deadTokens.length) await db.from('push_tokens').delete().in('token', deadTokens);

  const now = new Date().toISOString();
  const pushed = outbox.filter((n) => byPerson.has(n.recipient_id)).map((n) => n.id);
  const inAppOnly = outbox.filter((n) => !byPerson.has(n.recipient_id)).map((n) => n.id);
  if (pushed.length) await db.from('notifications').update({ sent_at: now, channel: 'push' }).in('id', pushed);
  if (inAppOnly.length) await db.from('notifications').update({ sent_at: now }).in('id', inAppOnly);

  return Response.json({ sent: messages.length, notifications: outbox.length, removed_tokens: deadTokens.length });
});

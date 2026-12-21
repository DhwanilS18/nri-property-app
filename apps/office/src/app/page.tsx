'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { canUseApp, getMyProfile, type Profile } from '@nri/shared';
import { getSupabase } from '@/lib/supabase';

interface Counts {
  properties: number;
  overdue: number;
  renewals: number;
  quotesWaiting: number;
}

export default function OfficeHome() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const db = getSupabase();
    const load = async (s: Session | null) => {
      setSession(s);
      setProfile(s ? await getMyProfile(db).catch(() => null) : null);
      setLoading(false);
    };
    db.auth.getSession().then(({ data }) => load(data.session));
    const { data } = db.auth.onAuthStateChange((_e, s) => {
      load(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (loading) return <main className="page">Loading…</main>;
  if (!session) return <SignIn />;
  if (!canUseApp('office', profile?.role)) {
    return (
      <main className="page">
        <p>This account is not set up for the office app.</p>
        <button onClick={() => getSupabase().auth.signOut()}>Sign out</button>
      </main>
    );
  }
  return <Dashboard profile={profile!} />;
}

function SignIn() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const auth = getSupabase().auth;
    const { error: err } = sent
      ? await auth.verifyOtp({ email, token: code.trim(), type: 'email' })
      : await auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (err) setError(err.message);
    else if (!sent) setSent(true);
  };

  return (
    <main className="page narrow">
      <h1>Office sign-in</h1>
      <form onSubmit={submit} className="stack">
        <label>
          Work email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={sent} />
        </label>
        {sent && (
          <label>
            6-digit code from your email
            <input inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} required />
          </label>
        )}
        <button type="submit">{sent ? 'Sign in' : 'Email me a code'}</button>
        {error && <p className="error">{error}</p>}
      </form>
    </main>
  );
}

function Dashboard({ profile }: { profile: Profile }) {
  const [counts, setCounts] = useState<Counts | null>(null);

  useEffect(() => {
    const db = getSupabase();
    const count = async (table: string, filter?: (q: any) => any) => {
      let q = db.from(table).select('*', { count: 'exact', head: true });
      if (filter) q = filter(q);
      const { count: n } = await q;
      return n ?? 0;
    };
    Promise.all([
      count('properties'),
      count('overdue_jobs'),
      count('renewals_due'),
      count('quotes', (q) => q.eq('status', 'sent')),
    ]).then(([properties, overdue, renewals, quotesWaiting]) =>
      setCounts({ properties, overdue, renewals, quotesWaiting }),
    );
  }, []);

  return (
    <main className="page">
      <header className="bar">
        <h1>Office dashboard</h1>
        <span>
          {profile.full_name ?? profile.email} ·{' '}
          <button className="linklike" onClick={() => getSupabase().auth.signOut()}>
            Sign out
          </button>
        </span>
      </header>
      <section className="tiles">
        <Tile label="Homes under management" value={counts?.properties} />
        <Tile label="Overdue jobs" value={counts?.overdue} />
        <Tile label="Agreements due for renewal" value={counts?.renewals} />
        <Tile label="Quotes waiting for owners" value={counts?.quotesWaiting} />
      </section>
    </main>
  );
}

function Tile({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="tile">
      <div className="tile-value">{value ?? '–'}</div>
      <div className="tile-label">{label}</div>
    </div>
  );
}

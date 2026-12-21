'use client';

import { useState, type FormEvent } from 'react';
import { getSupabase } from '@/lib/supabase';

export function SignIn() {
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

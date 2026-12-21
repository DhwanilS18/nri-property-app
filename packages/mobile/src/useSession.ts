import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getMyProfile, type Profile } from '@nri/shared';
import { getSupabase } from './supabase';

export interface SessionState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
}

/** The signed-in user and their profile (role, name, time zone). */
export function useSession(): SessionState {
  const [state, setState] = useState<SessionState>({ loading: true, session: null, profile: null });

  useEffect(() => {
    const db = getSupabase();
    let alive = true;
    const load = async (session: Session | null) => {
      const profile = session ? await getMyProfile(db).catch(() => null) : null;
      if (alive) setState({ loading: false, session, profile });
    };
    db.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = db.auth.onAuthStateChange((_event, session) => {
      load(session);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return state;
}

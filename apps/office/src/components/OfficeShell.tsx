'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { canUseApp, getMyProfile, type Profile } from '@nri/shared';
import { getSupabase } from '@/lib/supabase';
import { SignIn } from './SignIn';

const ProfileContext = createContext<Profile | null>(null);
export const useStaff = () => useContext(ProfileContext)!;

const NAV = [
  { href: '/', label: 'Dashboard' },
  { href: '/owners', label: 'Owners' },
  { href: '/properties', label: 'Properties' },
  { href: '/leads', label: 'Leads' },
  { href: '/tenants', label: 'Tenants' },
  { href: '/compliance', label: 'Compliance' },
  { href: '/rent', label: 'Rent' },
  { href: '/invoices', label: 'Invoices' },
  { href: '/chat', label: 'Messages' },
  { href: '/jobs', label: 'Jobs' },
  { href: '/quotes', label: 'Quotes' },
  { href: '/vendors', label: 'Vendors' },
  { href: '/reports', label: 'Reports' },
  { href: '/team', label: 'Team' },
  { href: '/import', label: 'Import' },
];

/** Signs office staff in and wraps every page with the navigation bar. */
export function OfficeShell({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const path = usePathname();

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
  if (!profile || !canUseApp('office', profile.role)) {
    return (
      <main className="page">
        <p>This account is not set up for the office app.</p>
        <button onClick={() => getSupabase().auth.signOut()}>Sign out</button>
      </main>
    );
  }

  return (
    <ProfileContext.Provider value={profile}>
      <nav className="nav">
        <div className="nav-inner">
          <strong>Office</strong>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={isActive(path, n.href) ? 'active' : ''}>
              {n.label}
            </Link>
          ))}
          <span className="spacer" />
          <span className="muted">{profile.full_name ?? profile.email}</span>
          <button className="linklike" onClick={() => getSupabase().auth.signOut()}>
            Sign out
          </button>
        </div>
      </nav>
      <main className="page">{children}</main>
    </ProfileContext.Provider>
  );
}

function isActive(path: string, href: string) {
  return href === '/' ? path === '/' : path.startsWith(href);
}

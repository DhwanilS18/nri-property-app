'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';

interface Tile {
  label: string;
  href: string;
  value?: number;
}

export default function Dashboard() {
  const [tiles, setTiles] = useState<Tile[]>([
    { label: 'Homes under management', href: '/properties' },
    { label: 'Homes waiting for a manager', href: '/properties?filter=unassigned' },
    { label: 'Owners waiting for verification', href: '/owners?filter=in_review' },
    { label: 'Overdue jobs', href: '/jobs?filter=overdue' },
    { label: 'Agreements due for renewal', href: '/properties' },
    { label: 'Quotes waiting for owners', href: '/quotes' },
  ]);

  useEffect(() => {
    const db = getSupabase();
    const head = { count: 'exact' as const, head: true };
    Promise.all([
      db.from('properties').select('*', head).neq('status', 'offboarded'),
      db.from('properties').select('*', head).is('manager_id', null).neq('status', 'offboarded'),
      db.from('owner_verification').select('*', head).eq('status', 'in_review'),
      db.from('overdue_jobs').select('*', head),
      db.from('renewals_due').select('*', head),
      db.from('quotes').select('*', head).eq('status', 'sent'),
    ]).then((results) => setTiles((t) => t.map((tile, i) => ({ ...tile, value: results[i].count ?? 0 }))));
  }, []);

  return (
    <>
      <h1>Dashboard</h1>
      <section className="tiles">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="tile">
            <div className="tile-value">{t.value ?? '–'}</div>
            <div className="tile-label">{t.label}</div>
          </Link>
        ))}
      </section>
    </>
  );
}

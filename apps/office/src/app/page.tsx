'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';

interface Kpi {
  key: string;
  label: string;
  value: number | null;
  unit: string;
  target: string;
  on_target: boolean | null;
}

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
    { label: 'Agreements due for renewal', href: '/compliance' },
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
      <Kpis />
    </>
  );
}

/** The ten numbers from the revenue plan that tell us whether the business works. */
function Kpis() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [rows, setRows] = useState<Kpi[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSupabase()
      .rpc('kpis', { p_month: `${month}-01` })
      .then(({ data, error: err }) => {
        if (err) setError(err.message);
        else setRows((data as Kpi[]) ?? []);
      });
  }, [month]);

  const show = (k: Kpi) =>
    k.value === null ? 'No data yet' : k.unit === '₹ a month' ? `₹${Number(k.value).toLocaleString('en-IN')} a month` : `${k.value}${k.unit === '%' ? '%' : ` ${k.unit}`}`;

  return (
    <section>
      <h2>
        KPIs for{' '}
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="KPI month" />
      </h2>
      {error && <p className="error">{error}</p>}
      {rows && (
        <table>
          <thead>
            <tr>
              <th>KPI</th>
              <th>This month</th>
              <th>Target</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((k) => (
              <tr key={k.key}>
                <td>{k.label}</td>
                <td>{show(k)}</td>
                <td className="muted">{k.target}</td>
                <td>{k.value === null || k.on_target === null ? '' : k.on_target ? '✓ On target' : <span className="bad">Below target</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

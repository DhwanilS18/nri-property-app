'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { humanize } from '@/lib/format';
import { useFilter } from '@/lib/useFilter';

interface OwnerRow {
  owner_id: string;
  full_name: string | null;
  country: string | null;
  time_zone: string | null;
  status: 'documents_needed' | 'in_review' | 'verified';
}

const FILTERS = ['all', 'in_review', 'documents_needed', 'verified'];

export default function Owners() {
  const [rows, setRows] = useState<OwnerRow[] | null>(null);
  const [filter, setFilter] = useFilter();

  useEffect(() => {
    let q = getSupabase().from('owner_verification').select('*').order('full_name');
    if (filter !== 'all') q = q.eq('status', filter);
    q.then(({ data }) => setRows((data as OwnerRow[]) ?? []));
  }, [filter]);

  return (
    <>
      <h1>Owners</h1>
      <div className="filters">
        {FILTERS.map((f) => (
          <button key={f} className={f === filter ? 'chip on' : 'chip'} onClick={() => setFilter(f)}>
            {humanize(f)}
          </button>
        ))}
      </div>
      {rows === null ? (
        <p>Loading…</p>
      ) : rows.length === 0 ? (
        <p className="muted">No owners here.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Country</th>
              <th>Time zone</th>
              <th>Verification</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.owner_id}>
                <td>
                  <Link href={`/owners/${o.owner_id}`}>{o.full_name ?? 'No name yet'}</Link>
                </td>
                <td>{o.country ?? '–'}</td>
                <td>{o.time_zone ?? '–'}</td>
                <td>
                  <span className={`badge ${o.status}`}>{humanize(o.status)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

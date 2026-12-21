'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { humanize } from '@/lib/format';
import { useFilter } from '@/lib/useFilter';

interface Row {
  id: string;
  title: string | null;
  address_line: string;
  area: string | null;
  status: string;
  plan: string | null;
  owner: { full_name: string | null } | null;
  manager: { full_name: string | null } | null;
}

const FILTERS = ['all', 'unassigned', 'onboarding', 'vacant', 'listed', 'rented'];

export default function Properties() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [filter, setFilter] = useFilter();

  useEffect(() => {
    let q = getSupabase()
      .from('properties')
      .select(
        'id, title, address_line, area, status, plan, owner:profiles!properties_owner_id_fkey(full_name), manager:profiles!properties_manager_id_fkey(full_name)',
      )
      .neq('status', 'offboarded')
      .order('created_at', { ascending: false });
    if (filter === 'unassigned') q = q.is('manager_id', null);
    else if (filter !== 'all') q = q.eq('status', filter);
    q.then(({ data }) => setRows((data as unknown as Row[]) ?? []));
  }, [filter]);

  return (
    <>
      <h1>Properties</h1>
      <div className="filters">
        {FILTERS.map((f) => (
          <button key={f} className={f === filter ? 'chip on' : 'chip'} onClick={() => setFilter(f)}>
            {f === 'unassigned' ? 'No manager' : humanize(f)}
          </button>
        ))}
      </div>
      {rows === null ? (
        <p>Loading…</p>
      ) : rows.length === 0 ? (
        <p className="muted">No properties here.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Property</th>
              <th>Area</th>
              <th>Owner</th>
              <th>Plan</th>
              <th>Status</th>
              <th>Manager</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/properties/${p.id}`}>{p.title ?? p.address_line}</Link>
                </td>
                <td>{p.area ?? '–'}</td>
                <td>{p.owner?.full_name ?? '–'}</td>
                <td>{humanize(p.plan)}</td>
                <td>{humanize(p.status)}</td>
                <td>{p.manager?.full_name ?? <span className="warn">Not assigned</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

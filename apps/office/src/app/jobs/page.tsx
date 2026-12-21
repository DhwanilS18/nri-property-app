'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, errorText, humanize } from '@/lib/format';
import { useFilter } from '@/lib/useFilter';
import { ManagerPicker } from '@/components/ManagerPicker';

interface Job {
  id: string;
  type: string;
  status: string;
  due_on: string;
  assignee_id: string | null;
  property: { id: string; title: string | null; address_line: string; area: string | null } | null;
}

const FILTERS = ['open', 'overdue', 'unassigned'];

export default function Jobs() {
  const [rows, setRows] = useState<Job[] | null>(null);
  const [filter, setFilter] = useFilter('open');
  const [error, setError] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const load = useCallback(() => {
    let q = getSupabase()
      .from('jobs')
      .select('id, type, status, due_on, assignee_id, property:properties(id, title, address_line, area)')
      .in('status', ['scheduled', 'in_progress'])
      .order('due_on');
    if (filter === 'overdue') q = q.lt('due_on', today);
    if (filter === 'unassigned') q = q.is('assignee_id', null);
    q.then(({ data }) => setRows((data as unknown as Job[]) ?? []));
  }, [filter, today]);

  useEffect(load, [load]);

  const reassign = async (jobId: string, assignee: string) => {
    setError(null);
    const { error: err } = await getSupabase().rpc('assign_job', { p_job: jobId, p_assignee: assignee });
    if (err) setError(errorText(err));
    else load();
  };

  return (
    <>
      <h1>Jobs</h1>
      <div className="filters">
        {FILTERS.map((f) => (
          <button key={f} className={f === filter ? 'chip on' : 'chip'} onClick={() => setFilter(f)}>
            {humanize(f)}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {rows === null ? (
        <p>Loading…</p>
      ) : rows.length === 0 ? (
        <p className="muted">No jobs here.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Job</th>
              <th>Property</th>
              <th>Due</th>
              <th>Status</th>
              <th>Field manager</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((j) => (
              <tr key={j.id}>
                <td>{humanize(j.type)}</td>
                <td>
                  {j.property && (
                    <Link href={`/properties/${j.property.id}`}>{j.property.title ?? j.property.address_line}</Link>
                  )}
                </td>
                <td className={j.due_on < today ? 'warn' : ''}>
                  {day(j.due_on)}
                  {j.due_on < today ? ' (overdue)' : ''}
                </td>
                <td>{humanize(j.status)}</td>
                <td>
                  <ManagerPicker value={j.assignee_id} onPick={(m) => reassign(j.id, m)} label="Field manager" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

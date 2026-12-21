'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, humanize } from '@/lib/format';

interface ManagerRow {
  manager_id: string;
  full_name: string | null;
  homes: number;
  open_jobs: number;
  overdue_jobs: number;
  avg_hours_to_quote: number | null;
  inspections_on_time_pct: number | null;
}
interface VacancyRow {
  property_id: string;
  title: string | null;
  address_line: string;
  area: string | null;
  status: string;
  plan: string | null;
  last_tenancy_ended: string | null;
  days_empty: number | null;
  leads: number;
}

/** A8: repair response times, open jobs and vacancy days. */
export default function Reports() {
  const [managers, setManagers] = useState<ManagerRow[] | null>(null);
  const [vacancy, setVacancy] = useState<VacancyRow[] | null>(null);

  useEffect(() => {
    const db = getSupabase();
    db.from('manager_report')
      .select('*')
      .order('overdue_jobs', { ascending: false })
      .then(({ data }) => setManagers((data as ManagerRow[]) ?? []));
    db.from('vacancy_report')
      .select('*')
      .order('days_empty', { ascending: false })
      .then(({ data }) => setVacancy((data as VacancyRow[]) ?? []));
  }, []);

  return (
    <>
      <h1>Reports</h1>
      <h2>Field managers (last 90 days)</h2>
      {managers === null ? (
        <p>Loading…</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Manager</th>
              <th>Homes</th>
              <th>Open jobs</th>
              <th>Overdue</th>
              <th>Hours to quote (target 48)</th>
              <th>Inspections on time (target 95%)</th>
            </tr>
          </thead>
          <tbody>
            {managers.map((m) => (
              <tr key={m.manager_id}>
                <td>{m.full_name ?? 'Field manager'}</td>
                <td>{m.homes}</td>
                <td>
                  <Link href="/jobs">{m.open_jobs}</Link>
                </td>
                <td className={m.overdue_jobs > 0 ? 'bad' : ''}>{m.overdue_jobs}</td>
                <td className={m.avg_hours_to_quote !== null && m.avg_hours_to_quote > 48 ? 'bad' : ''}>
                  {m.avg_hours_to_quote ?? '–'}
                </td>
                <td className={m.inspections_on_time_pct !== null && m.inspections_on_time_pct < 95 ? 'bad' : ''}>
                  {m.inspections_on_time_pct === null ? '–' : `${m.inspections_on_time_pct}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Empty homes</h2>
      {vacancy === null ? (
        <p>Loading…</p>
      ) : vacancy.length === 0 ? (
        <p className="muted">Every home is let.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Home</th>
              <th>Status</th>
              <th>Plan</th>
              <th>Last tenant left</th>
              <th>Days empty</th>
              <th>Leads</th>
            </tr>
          </thead>
          <tbody>
            {vacancy.map((v) => (
              <tr key={v.property_id}>
                <td>
                  <Link href={`/properties/${v.property_id}`}>{v.title ?? v.address_line}</Link>
                  {v.area ? `, ${v.area}` : ''}
                </td>
                <td>{humanize(v.status)}</td>
                <td>{humanize(v.plan)}</td>
                <td>{day(v.last_tenancy_ended)}</td>
                <td className={(v.days_empty ?? 0) > 30 && v.plan === 'rent_and_manage' ? 'bad' : ''}>{v.days_empty ?? '–'}</td>
                <td>
                  <Link href="/leads">{v.leads}</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

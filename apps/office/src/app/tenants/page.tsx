'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, humanize } from '@/lib/format';
import { useFilter } from '@/lib/useFilter';

interface Tenancy {
  id: string;
  status: string;
  rent_inr: number;
  start_on: string;
  end_on: string;
  agreement_signed_at: string | null;
  police_registered_at: string | null;
  tenant: { full_name: string | null; phone: string | null } | null;
  property: { id: string; title: string | null; address_line: string } | null;
}
interface Application {
  id: string;
  status: string;
  rent_offered_inr: number | null;
  created_at: string;
  applicant: { full_name: string | null; phone: string | null } | null;
  property: { id: string; title: string | null; address_line: string } | null;
  screenings: { kind: string; status: string }[];
}

const FILTERS = ['current', 'applicants', 'past'];

export default function Tenants() {
  const [filter, setFilter] = useFilter('current');
  const [tenancies, setTenancies] = useState<Tenancy[] | null>(null);
  const [apps, setApps] = useState<Application[] | null>(null);

  useEffect(() => {
    const db = getSupabase();
    if (filter === 'applicants') {
      db.from('applications')
        .select(
          'id, status, rent_offered_inr, created_at, applicant:profiles!applications_applicant_id_fkey(full_name, phone), property:properties(id, title, address_line), screenings(kind, status)',
        )
        .in('status', ['applied', 'screening', 'shortlisted', 'approved'])
        .order('created_at', { ascending: false })
        .then(({ data }) => setApps((data as unknown as Application[]) ?? []));
    } else {
      db.from('tenancies')
        .select(
          'id, status, rent_inr, start_on, end_on, agreement_signed_at, police_registered_at, tenant:profiles!tenancies_tenant_id_fkey(full_name, phone), property:properties(id, title, address_line)',
        )
        .in('status', filter === 'past' ? ['ended'] : ['draft', 'signed', 'active', 'notice'])
        .order('end_on')
        .then(({ data }) => setTenancies((data as unknown as Tenancy[]) ?? []));
    }
  }, [filter]);

  return (
    <>
      <h1>Tenants</h1>
      <div className="filters">
        {FILTERS.map((f) => (
          <button key={f} className={f === filter ? 'chip on' : 'chip'} onClick={() => setFilter(f)}>
            {humanize(f)}
          </button>
        ))}
      </div>

      {filter === 'applicants' ? (
        apps === null ? (
          <p>Loading…</p>
        ) : apps.length === 0 ? (
          <p className="muted">No open applications.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Applicant</th>
                <th>Property</th>
                <th>Rent offered</th>
                <th>ID check</th>
                <th>Background check</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {apps.map((a) => (
                <tr key={a.id}>
                  <td>
                    <Link href={`/applications/${a.id}`}>{a.applicant?.full_name ?? 'Applicant'}</Link>{' '}
                    <span className="muted">{a.applicant?.phone}</span>
                  </td>
                  <td>{a.property && <Link href={`/properties/${a.property.id}`}>{a.property.title ?? a.property.address_line}</Link>}</td>
                  <td>{a.rent_offered_inr ? `₹${Number(a.rent_offered_inr).toLocaleString('en-IN')}` : '–'}</td>
                  <td>{humanize(a.screenings.find((s) => s.kind === 'id_check')?.status ?? 'not started')}</td>
                  <td>{humanize(a.screenings.find((s) => s.kind === 'background_check')?.status ?? 'not started')}</td>
                  <td>{humanize(a.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      ) : tenancies === null ? (
        <p>Loading…</p>
      ) : tenancies.length === 0 ? (
        <p className="muted">No tenants here.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Tenant</th>
              <th>Property</th>
              <th>Rent</th>
              <th>Agreement</th>
              <th>Police registration</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {tenancies.map((t) => (
              <tr key={t.id}>
                <td>
                  <Link href={`/tenancies/${t.id}`}>{t.tenant?.full_name ?? 'Tenant'}</Link> <span className="muted">{t.tenant?.phone}</span>
                </td>
                <td>{t.property && <Link href={`/properties/${t.property.id}`}>{t.property.title ?? t.property.address_line}</Link>}</td>
                <td>₹{Number(t.rent_inr).toLocaleString('en-IN')}</td>
                <td>
                  {t.agreement_signed_at ? `Signed · ends ${day(t.end_on)}` : <span className="warn">Not signed</span>}
                </td>
                <td>{t.police_registered_at ? day(t.police_registered_at) : <span className="warn">Not recorded</span>}</td>
                <td>{humanize(t.status)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

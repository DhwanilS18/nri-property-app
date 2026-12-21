'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, humanize } from '@/lib/format';

interface Row {
  tenancy_id: string;
  property_id: string;
  status: string;
  end_on: string;
  days_left: number;
  renewal_reminder_on: string;
  missing: string[];
}
interface Names {
  [tenancyId: string]: { tenant: string; property: string };
}

/** A4: every current tenancy and what it still needs. */
export default function Compliance() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [names, setNames] = useState<Names>({});

  useEffect(() => {
    const db = getSupabase();
    db.from('compliance')
      .select('*')
      .order('end_on')
      .then(async ({ data }) => {
        const list = (data as Row[]) ?? [];
        setRows(list);
        if (!list.length) return;
        const { data: t } = await db
          .from('tenancies')
          .select('id, tenant:profiles!tenancies_tenant_id_fkey(full_name), property:properties(title, address_line)')
          .in(
            'id',
            list.map((r) => r.tenancy_id),
          );
        const map: Names = {};
        for (const x of (t as unknown as { id: string; tenant: { full_name: string | null } | null; property: { title: string | null; address_line: string } | null }[]) ?? []) {
          map[x.id] = { tenant: x.tenant?.full_name ?? 'Tenant', property: x.property?.title ?? x.property?.address_line ?? '' };
        }
        setNames(map);
      });
  }, []);

  const needing = rows?.filter((r) => r.missing.length > 0) ?? [];

  return (
    <>
      <h1>Compliance</h1>
      <p className="muted">
        {rows === null ? 'Loading…' : `${needing.length} of ${rows.length} tenancies need something. Renewal reminders start 60 days before the end date.`}
      </p>
      {rows && rows.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Tenant</th>
              <th>Property</th>
              <th>Status</th>
              <th>Ends</th>
              <th>Still needed</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.tenancy_id}>
                <td>
                  <Link href={`/tenancies/${r.tenancy_id}`}>{names[r.tenancy_id]?.tenant ?? 'Tenant'}</Link>
                </td>
                <td>
                  <Link href={`/properties/${r.property_id}`}>{names[r.tenancy_id]?.property ?? 'Property'}</Link>
                </td>
                <td>{humanize(r.status)}</td>
                <td className={r.days_left <= 60 ? 'warn' : ''}>
                  {day(r.end_on)} ({r.days_left} days)
                </td>
                <td>
                  {r.missing.length === 0 ? (
                    <span className="good">All done</span>
                  ) : (
                    r.missing.map((m) => (
                      <span key={m} className="badge in_review" style={{ marginRight: 4 }}>
                        {humanize(m)}
                      </span>
                    ))
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

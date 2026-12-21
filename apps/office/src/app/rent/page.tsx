'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, errorText, humanize } from '@/lib/format';
import { openFile } from '@/lib/files';
import { useFilter } from '@/lib/useFilter';

interface RentRow {
  id: string;
  period: string;
  due_on: string;
  amount_inr: number;
  tds_inr: number;
  status: 'due' | 'late' | 'proof_uploaded' | 'confirmed';
  paid_on: string | null;
  payment_ref: string | null;
  property_id: string;
  address_line: string;
  tenant_name: string | null;
  proof_path: string | null;
}

const FILTERS = ['proof_uploaded', 'late', 'due', 'confirmed', 'all'];
const LABEL: Record<string, string> = {
  proof_uploaded: 'Proof to check',
  late: 'Late',
  due: 'Due',
  confirmed: 'Confirmed',
  all: 'All',
};
const inr = (n: number) => `₹${Number(n).toLocaleString('en-IN')}`;

/** T4, office side: check the tenant's proof against the owner's statement and confirm it. */
export default function Rent() {
  const [filter, setFilter] = useFilter('proof_uploaded');
  const [rows, setRows] = useState<RentRow[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    let q = getSupabase().from('rent_board').select('*').order('due_on', { ascending: true }).limit(300);
    if (filter !== 'all') q = q.eq('status', filter);
    q.then(({ data }) => setRows((data as RentRow[]) ?? []));
  }, [filter]);

  useEffect(load, [load]);

  const run = async () => {
    setMsg(null);
    const { data, error } = await getSupabase().rpc('run_rent_cycle');
    if (error) return setMsg(errorText(error));
    const r = data as { created: number; reminded: number; late: number };
    setMsg(`Created ${r.created} rent records, sent ${r.reminded} reminders, flagged ${r.late} late.`);
    load();
  };

  const confirm = async (r: RentRow) => {
    const tds = window.prompt(`TDS deducted for ${r.tenant_name ?? 'this tenant'} (₹)`, String(r.tds_inr ?? 0));
    if (tds === null) return;
    const { error } = await getSupabase()
      .from('rent_records')
      .update({ status: 'confirmed', tds_inr: Number(tds) || 0 })
      .eq('id', r.id);
    if (error) setMsg(errorText(error));
    load();
  };

  return (
    <>
      <h1>Rent</h1>
      <p className="muted">
        Rent goes straight to the owner. We record the tenant&apos;s proof and confirm it. The rent cycle runs daily at 9:00 IST; run
        it now if you need to.
      </p>
      <div className="filters">
        {FILTERS.map((f) => (
          <button key={f} className={f === filter ? 'chip on' : 'chip'} onClick={() => setFilter(f)}>
            {LABEL[f]}
          </button>
        ))}
        <button onClick={run}>Run rent cycle now</button>
      </div>
      {msg && <p className="notice">{msg}</p>}
      {rows === null ? (
        <p>Loading…</p>
      ) : rows.length === 0 ? (
        <p className="muted">Nothing here.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Property</th>
              <th>Tenant</th>
              <th>Month</th>
              <th>Due</th>
              <th>Rent</th>
              <th>TDS</th>
              <th>Reference</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/properties/${r.property_id}`}>{r.address_line}</Link>
                </td>
                <td>{r.tenant_name ?? '–'}</td>
                <td>{new Date(r.period).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</td>
                <td>{day(r.due_on)}</td>
                <td>{inr(r.amount_inr)}</td>
                <td>{r.tds_inr > 0 ? inr(r.tds_inr) : '–'}</td>
                <td>
                  {r.payment_ref ?? '–'}
                  {r.proof_path && (
                    <>
                      {' '}
                      <button className="linklike" onClick={() => openFile('documents', r.proof_path!)}>
                        Receipt
                      </button>
                    </>
                  )}
                </td>
                <td className={r.status === 'late' ? 'bad' : ''}>{LABEL[r.status] ?? humanize(r.status)}</td>
                <td>{r.status !== 'confirmed' && <button onClick={() => confirm(r)}>Confirm</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

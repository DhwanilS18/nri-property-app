'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, errorText, humanize } from '@/lib/format';
import { useFilter } from '@/lib/useFilter';

interface Invoice {
  id: string;
  number: string | null;
  kind: string;
  description: string | null;
  amount_inr: number;
  gst_inr: number;
  status: 'draft' | 'issued' | 'paid' | 'void';
  issued_on: string | null;
  paid_on: string | null;
  payment_url: string | null;
  property: { id: string; title: string | null; address_line: string } | null;
  owner: { full_name: string | null } | null;
}

const FILTERS = ['draft', 'issued', 'paid', 'void', 'all'];
const inr = (n: number) => `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const lastMonth = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth() - 1, 1)).toISOString().slice(0, 7);
};

/** A6: GST invoices for our fees. Drafts are made on the 1st; check them, then issue. */
export default function Invoices() {
  const [filter, setFilter] = useFilter('draft');
  const [rows, setRows] = useState<Invoice[] | null>(null);
  const [month, setMonth] = useState(lastMonth);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    let q = getSupabase()
      .from('invoices')
      .select('id, number, kind, description, amount_inr, gst_inr, status, issued_on, paid_on, payment_url, property:properties(id, title, address_line), owner:profiles!invoices_owner_id_fkey(full_name)')
      .order('created_at', { ascending: false })
      .limit(300);
    if (filter !== 'all') q = q.eq('status', filter);
    q.then(({ data }) => setRows((data as unknown as Invoice[]) ?? []));
  }, [filter]);

  useEffect(load, [load]);

  const act = async (fn: () => PromiseLike<{ error: unknown }>, done?: string) => {
    setMsg(null);
    const { error } = await fn();
    if (error) setMsg(errorText(error));
    else if (done) setMsg(done);
    load();
  };

  const generate = async () => {
    setMsg(null);
    const { data, error } = await getSupabase().rpc('generate_fee_invoices', { p_month: `${month}-01` });
    if (error) return setMsg(errorText(error));
    setMsg(`${data} draft invoices made for ${month}.`);
    load();
  };

  const db = getSupabase();
  const drafts = (rows ?? []).filter((r) => r.status === 'draft');

  return (
    <>
      <h1>Invoices</h1>
      <p className="muted">
        Our fees: 9% of rent while a tenant is in, the Home Care fee for empty homes, 10% of approved repair bills. GST at 18% is
        added automatically. Issued invoices cannot be edited; cancel and redo instead.
      </p>
      <div className="filters">
        {FILTERS.map((f) => (
          <button key={f} className={f === filter ? 'chip on' : 'chip'} onClick={() => setFilter(f)}>
            {f === 'void' ? 'Cancelled' : humanize(f)}
          </button>
        ))}
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month to bill" />
        <button onClick={generate}>Make drafts for this month</button>
        {filter === 'draft' && drafts.length > 0 && (
          <button
            onClick={async () => {
              for (const d of drafts) {
                const { error } = await db.rpc('issue_invoice', { p_invoice: d.id });
                if (error) return setMsg(errorText(error));
              }
              setMsg(`Issued ${drafts.length} invoices.`);
              load();
            }}
          >
            Issue all {drafts.length}
          </button>
        )}
      </div>
      {msg && <p className="notice">{msg}</p>}
      {rows === null ? (
        <p>Loading…</p>
      ) : rows.length === 0 ? (
        <p className="muted">No invoices here.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Number</th>
              <th>Owner</th>
              <th>Property</th>
              <th>For</th>
              <th>Amount</th>
              <th>GST</th>
              <th>Total</th>
              <th>Issued</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.number ?? 'Draft'}</td>
                <td>{r.owner?.full_name ?? '–'}</td>
                <td>{r.property && <Link href={`/properties/${r.property.id}`}>{r.property.title ?? r.property.address_line}</Link>}</td>
                <td>{r.description ?? humanize(r.kind)}</td>
                <td>{inr(r.amount_inr)}</td>
                <td>{inr(r.gst_inr)}</td>
                <td>{inr(Number(r.amount_inr) + Number(r.gst_inr))}</td>
                <td>{day(r.issued_on)}</td>
                <td>{r.status === 'void' ? 'Cancelled' : humanize(r.status)}</td>
                <td>
                  {r.status === 'draft' && (
                    <>
                      <button onClick={() => act(() => db.rpc('issue_invoice', { p_invoice: r.id }))}>Issue</button>{' '}
                      <button
                        onClick={() => {
                          const v = window.prompt('Amount before GST (₹)', String(r.amount_inr));
                          if (v) act(() => db.from('invoices').update({ amount_inr: Number(v) }).eq('id', r.id));
                        }}
                      >
                        Edit
                      </button>{' '}
                      <button onClick={() => act(() => db.from('invoices').delete().eq('id', r.id))}>Delete</button>
                    </>
                  )}
                  {r.status === 'issued' && (
                    <>
                      <button onClick={() => act(() => db.from('invoices').update({ status: 'paid' }).eq('id', r.id))}>Mark paid</button>{' '}
                      <button
                        onClick={() => {
                          const url = window.prompt('Payment link for the owner (https://…)', r.payment_url ?? '');
                          if (url !== null) act(() => db.from('invoices').update({ payment_url: url.trim() || null }).eq('id', r.id));
                        }}
                      >
                        {r.payment_url ? 'Change pay link' : 'Add pay link'}
                      </button>{' '}
                      <button
                        onClick={() => {
                          if (window.confirm(`Cancel ${r.number}? This cannot be undone.`))
                            act(() => db.from('invoices').update({ status: 'void' }).eq('id', r.id));
                        }}
                      >
                        Cancel
                      </button>
                    </>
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

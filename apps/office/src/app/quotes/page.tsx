'use client';

import Link from 'next/link';
import { Fragment, useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, humanize } from '@/lib/format';
import { useFilter } from '@/lib/useFilter';

interface Quote {
  id: string;
  status: string;
  total_inr: number;
  sent_at: string | null;
  created_at: string;
  repair: { category: string; description: string; urgent: boolean; created_at: string } | null;
  property: { id: string; title: string | null; address_line: string } | null;
  vendor: { name: string } | null;
}
interface Approval {
  subject_id: string;
  decision: string;
  amount_inr: number | null;
  note: string | null;
  decided_at: string;
  decider: { full_name: string | null } | null;
}

const FILTERS = ['sent', 'question', 'draft', 'approved', 'declined', 'all'];

/** A3: every quote, its status and its full approval history. */
export default function Quotes() {
  const [filter, setFilter] = useFilter('sent');
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [history, setHistory] = useState<Record<string, Approval[]>>({});
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let q = getSupabase()
      .from('quotes')
      .select(
        'id, status, total_inr, sent_at, created_at, repair:repair_requests(category, description, urgent, created_at), property:properties(id, title, address_line), vendor:vendors(name)',
      )
      .order('created_at', { ascending: false })
      .limit(200);
    if (filter !== 'all') q = q.eq('status', filter);
    q.then(({ data }) => setQuotes((data as unknown as Quote[]) ?? []));
  }, [filter]);

  const toggle = async (id: string) => {
    setOpen(open === id ? null : id);
    if (!history[id]) {
      const { data } = await getSupabase()
        .from('approvals')
        .select('subject_id, decision, amount_inr, note, decided_at, decider:profiles!approvals_decided_by_fkey(full_name)')
        .eq('subject_id', id)
        .order('decided_at');
      setHistory((h) => ({ ...h, [id]: (data as unknown as Approval[]) ?? [] }));
    }
  };

  // Hours from the repair report to the quote being sent: the KPI target is 48.
  const hoursToQuote = (q: Quote) =>
    q.sent_at && q.repair ? Math.round((Date.parse(q.sent_at) - Date.parse(q.repair.created_at)) / 36e5) : null;

  return (
    <>
      <h1>Quotes</h1>
      <div className="filters">
        {FILTERS.map((f) => (
          <button key={f} className={f === filter ? 'chip on' : 'chip'} onClick={() => setFilter(f)}>
            {f === 'sent' ? 'Waiting for owner' : f === 'question' ? 'Owner asked a question' : humanize(f)}
          </button>
        ))}
      </div>
      {quotes === null ? (
        <p>Loading…</p>
      ) : quotes.length === 0 ? (
        <p className="muted">No quotes here.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Repair</th>
              <th>Property</th>
              <th>Vendor</th>
              <th>Total</th>
              <th>Hours to quote</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {quotes.map((q) => {
              const h = hoursToQuote(q);
              return (
                <Fragment key={q.id}>
                  <tr>
                    <td>
                      {q.repair?.urgent ? <strong className="warn">Urgent · </strong> : null}
                      {humanize(q.repair?.category)}
                      <div className="muted">{q.repair?.description}</div>
                    </td>
                    <td>{q.property && <Link href={`/properties/${q.property.id}`}>{q.property.title ?? q.property.address_line}</Link>}</td>
                    <td>{q.vendor?.name ?? '–'}</td>
                    <td>₹{Number(q.total_inr).toLocaleString('en-IN')}</td>
                    <td className={h !== null && h > 48 ? 'warn' : ''}>{h ?? '–'}</td>
                    <td>{humanize(q.status)}</td>
                    <td>
                      <button className="linklike" onClick={() => toggle(q.id)}>
                        {open === q.id ? 'Hide history' : 'History'}
                      </button>
                    </td>
                  </tr>
                  {open === q.id && (
                    <tr>
                      <td colSpan={7}>
                        {(history[q.id] ?? []).length === 0 ? (
                          <span className="muted">No decisions yet. Sent {day(q.sent_at)}.</span>
                        ) : (
                          <ul className="list">
                            {history[q.id].map((a, i) => (
                              <li key={i}>
                                {new Date(a.decided_at).toLocaleString('en-IN')}: <strong>{humanize(a.decision)}</strong> by{' '}
                                {a.decider?.full_name ?? 'owner'} for ₹{Number(a.amount_inr ?? 0).toLocaleString('en-IN')}
                                {a.note ? ` · "${a.note}"` : ''}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

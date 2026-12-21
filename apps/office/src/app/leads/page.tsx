'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, errorText, humanize } from '@/lib/format';

interface Funnel {
  property_id: string;
  title: string | null;
  address_line: string;
  status: string;
  listed_at: string | null;
  live_listings: number;
  leads: number;
  showings: number;
  invited: number;
}
interface Listing {
  id: string;
  portal: string;
  url: string | null;
  rent_asked_inr: number | null;
  listed_on: string;
  closed_on: string | null;
}
interface Lead {
  id: string;
  name: string;
  phone: string;
  source: string | null;
  status: string;
  notes: string | null;
  created_at: string;
  invite: { code: string } | null;
}

const PORTALS = ['NoBroker', 'MagicBricks', '99acres', 'Housing', 'OLX', 'Society board', 'Other'];

/** A5: where each empty home is listed and who has enquired; F6 showings are booked from here. */
export default function Leads() {
  const [funnel, setFunnel] = useState<Funnel[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    getSupabase()
      .from('lead_funnel')
      .select('*')
      .order('listed_at', { ascending: true, nullsFirst: false })
      .then(({ data }) => setFunnel((data as Funnel[]) ?? []));
  }, [open]);

  return (
    <>
      <h1>Listings and leads</h1>
      <p className="muted">Empty homes, where they are listed, and every enquiry from showing to invite. Target: let within 30 days.</p>
      {funnel === null ? (
        <p>Loading…</p>
      ) : funnel.length === 0 ? (
        <p className="muted">No empty homes right now.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Home</th>
              <th>Status</th>
              <th>Days listed</th>
              <th>Live listings</th>
              <th>Leads</th>
              <th>Showings</th>
              <th>Invited</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {funnel.map((f) => (
              <tr key={f.property_id}>
                <td>
                  <Link href={`/properties/${f.property_id}`}>{f.title ?? f.address_line}</Link>
                </td>
                <td>{humanize(f.status)}</td>
                <td className={f.listed_at && Date.now() - Date.parse(f.listed_at) > 30 * 864e5 ? 'bad' : ''}>
                  {f.listed_at ? Math.floor((Date.now() - Date.parse(f.listed_at)) / 864e5) : '–'}
                </td>
                <td>{f.live_listings}</td>
                <td>{f.leads}</td>
                <td>{f.showings}</td>
                <td>{f.invited}</td>
                <td>
                  <button onClick={() => setOpen(open === f.property_id ? null : f.property_id)}>
                    {open === f.property_id ? 'Close' : 'Open'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {open && <HomeLeads key={open} propertyId={open} />}
    </>
  );
}

function HomeLeads({ propertyId }: { propertyId: string }) {
  const [listings, setListings] = useState<Listing[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const db = getSupabase();

  const load = useCallback(async () => {
    const [li, le] = await Promise.all([
      db.from('listings').select('*').eq('property_id', propertyId).order('listed_on', { ascending: false }),
      db
        .from('leads')
        .select('id, name, phone, source, status, notes, created_at, invite:tenant_invites(code)')
        .eq('property_id', propertyId)
        .order('created_at', { ascending: false }),
    ]);
    setListings((li.data as Listing[]) ?? []);
    setLeads((le.data as unknown as Lead[]) ?? []);
  }, [db, propertyId]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn: () => PromiseLike<{ error: unknown }>, done?: string) => {
    setMsg(null);
    const { error } = await fn();
    setMsg(error ? errorText(error) : (done ?? null));
    load();
  };

  const addListing = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    e.currentTarget.reset();
    act(() =>
      db.from('listings').insert({
        property_id: propertyId,
        portal: String(f.get('portal')),
        url: String(f.get('url') || '') || null,
        rent_asked_inr: Number(f.get('rent')) || null,
      }),
    );
  };
  const addLead = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    e.currentTarget.reset();
    act(() =>
      db.from('leads').insert({
        property_id: propertyId,
        name: String(f.get('name')),
        phone: String(f.get('phone')),
        source: String(f.get('source') || '') || null,
      }),
    );
  };

  return (
    <section>
      <h2>Listings</h2>
      <ul>
        {listings.map((l) => (
          <li key={l.id}>
            {l.url ? (
              <a href={l.url} target="_blank" rel="noopener noreferrer">
                {l.portal}
              </a>
            ) : (
              l.portal
            )}{' '}
            · since {day(l.listed_on)}
            {l.rent_asked_inr ? ` · ₹${Number(l.rent_asked_inr).toLocaleString('en-IN')}` : ''}
            {l.closed_on ? (
              ` · closed ${day(l.closed_on)}`
            ) : (
              <>
                {' '}
                <button
                  className="linklike"
                  onClick={() => act(() => db.from('listings').update({ closed_on: new Date().toISOString().slice(0, 10) }).eq('id', l.id))}
                >
                  Close
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={addListing} className="filters">
        <select name="portal" aria-label="Portal">
          {PORTALS.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <input name="url" placeholder="Link to the listing" aria-label="Listing link" />
        <input name="rent" type="number" placeholder="Rent asked (₹)" aria-label="Rent asked" />
        <button type="submit">Add listing</button>
      </form>

      <h2>Leads</h2>
      <form onSubmit={addLead} className="filters">
        <input name="name" required placeholder="Name" aria-label="Lead name" />
        <input name="phone" required placeholder="+91…" aria-label="Lead phone" />
        <input name="source" placeholder="Source" aria-label="Lead source" list="portals" />
        <datalist id="portals">
          {PORTALS.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <button type="submit">Add lead</button>
      </form>
      {msg && <p className="notice">{msg}</p>}
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Phone</th>
            <th>Source</th>
            <th>Status</th>
            <th>Notes</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {leads.map((l) => (
            <tr key={l.id}>
              <td>{l.name}</td>
              <td>{l.phone}</td>
              <td>{l.source ?? '–'}</td>
              <td>{humanize(l.status)}</td>
              <td style={{ whiteSpace: 'pre-wrap' }}>{l.notes ?? ''}</td>
              <td>
                {l.status === 'new' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const at = String(new FormData(e.currentTarget).get('at'));
                      act(() => db.rpc('book_showing', { p_lead: l.id, p_at: new Date(at).toISOString() }), 'Showing booked with the manager.');
                    }}
                  >
                    <input type="datetime-local" name="at" required aria-label="Showing time" /> <button type="submit">Book showing</button>
                  </form>
                )}
                {l.status === 'shown' && (
                  <button onClick={() => act(() => db.rpc('invite_lead', { p_lead: l.id }), 'Invite made: send the code to the lead.')}>
                    Invite to apply
                  </button>
                )}
                {l.invite && (
                  <span>
                    Code <strong>{l.invite.code}</strong>
                  </span>
                )}
                {l.status !== 'lost' && l.status !== 'invited' && (
                  <>
                    {' '}
                    <button className="linklike" onClick={() => act(() => db.from('leads').update({ status: 'lost' }).eq('id', l.id))}>
                      Lost
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

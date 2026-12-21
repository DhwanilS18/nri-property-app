'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, errorText, humanize } from '@/lib/format';

interface Verification {
  owner_id: string;
  full_name: string | null;
  country: string | null;
  time_zone: string | null;
  status: string;
  verification_note: string | null;
}
interface Doc {
  id: string;
  kind: string;
  title: string | null;
  storage_path: string;
  created_at: string;
}
interface PropertyRow {
  id: string;
  title: string | null;
  address_line: string;
  area: string | null;
  status: string;
}

export default function OwnerDetail() {
  const { id } = useParams<{ id: string }>();
  const [owner, setOwner] = useState<Verification | null>(null);
  const [contact, setContact] = useState<{ phone: string | null; email: string | null; pan_number: string | null } | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [props, setProps] = useState<PropertyRow[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const [v, p, d, pr, pan] = await Promise.all([
      db.from('owner_verification').select('*').eq('owner_id', id).single(),
      db.from('profiles').select('phone, email').eq('id', id).single(),
      db.from('documents').select('*').eq('profile_id', id).order('created_at', { ascending: false }),
      db.from('properties').select('id, title, address_line, area, status').eq('owner_id', id),
      db.rpc('owner_pan', { p_owner: id }),
    ]);
    setOwner(v.data as Verification);
    setContact(p.data ? { ...p.data, pan_number: (pan.data as string | null) ?? null } : null);
    setDocs((d.data as Doc[]) ?? []);
    setProps((pr.data as PropertyRow[]) ?? []);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const open = async (doc: Doc) => {
    const { data, error: err } = await getSupabase().storage.from('documents').createSignedUrl(doc.storage_path, 300);
    if (err) setError(err.message);
    else window.open(data.signedUrl, '_blank', 'noopener');
  };

  const verify = async (ok: boolean) => {
    setError(null);
    const { error: err } = await getSupabase().rpc('verify_owner', { p_owner: id, p_ok: ok, p_note: ok ? null : note });
    if (err) setError(errorText(err));
    else {
      setNote('');
      load();
    }
  };

  if (!owner) return <p>Loading…</p>;

  return (
    <>
      <p>
        <Link href="/owners">← Owners</Link>
      </p>
      <h1>{owner.full_name ?? 'No name yet'}</h1>
      <dl className="facts">
        <dt>Phone</dt>
        <dd>{contact?.phone ?? '–'}</dd>
        <dt>Email</dt>
        <dd>{contact?.email ?? '–'}</dd>
        <dt>Country</dt>
        <dd>{owner.country ?? '–'}</dd>
        <dt>Time zone</dt>
        <dd>{owner.time_zone ?? '–'}</dd>
        <dt>PAN</dt>
        <dd>{contact?.pan_number ?? '–'}</dd>
        <dt>Verification</dt>
        <dd>
          <span className={`badge ${owner.status}`}>{humanize(owner.status)}</span>
          {owner.verification_note && <span className="muted"> · Sent back: {owner.verification_note}</span>}
        </dd>
      </dl>

      <h2>ID documents</h2>
      {docs.length === 0 ? (
        <p className="muted">Nothing uploaded yet.</p>
      ) : (
        <ul className="list">
          {docs.map((d) => (
            <li key={d.id}>
              <button className="linklike" onClick={() => open(d)}>
                {humanize(d.kind)}
              </button>{' '}
              <span className="muted">uploaded {day(d.created_at)}</span>
            </li>
          ))}
        </ul>
      )}

      {owner.status !== 'verified' && (
        <div className="card stack">
          <button onClick={() => verify(true)} disabled={owner.status !== 'in_review'}>
            ID and PAN checked: verify owner
          </button>
          <label>
            Or send back with a reason the owner will see
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="PAN photo is blurred" />
          </label>
          <button className="secondary" onClick={() => verify(false)}>
            Send back
          </button>
          {error && <p className="error">{error}</p>}
        </div>
      )}

      <h2>Properties</h2>
      {props.length === 0 ? (
        <p className="muted">No properties yet.</p>
      ) : (
        <ul className="list">
          {props.map((p) => (
            <li key={p.id}>
              <Link href={`/properties/${p.id}`}>{p.title ?? p.address_line}</Link>{' '}
              <span className="muted">
                {p.area} · {humanize(p.status)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

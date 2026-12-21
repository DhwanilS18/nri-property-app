'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, errorText, humanize } from '@/lib/format';
import { ManagerPicker } from '@/components/ManagerPicker';

interface Property {
  id: string;
  title: string | null;
  address_line: string;
  area: string | null;
  city: string;
  pincode: string | null;
  property_type: string;
  bedrooms: number | null;
  size_sqft: number | null;
  society_name: string | null;
  plan: string | null;
  status: string;
  manager_id: string | null;
  emergency_limit_inr: number;
  owner_id: string;
  owner: { full_name: string | null } | null;
}
interface Job {
  id: string;
  type: string;
  status: string;
  due_on: string;
  assignee: { full_name: string | null } | null;
}
interface Key {
  id: string;
  label: string;
  holder_name: string | null;
  held_since: string;
}

export default function PropertyDetail() {
  const { id } = useParams<{ id: string }>();
  const [p, setP] = useState<Property | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [keys, setKeys] = useState<Key[]>([]);
  const [photoCount, setPhotoCount] = useState(0);
  const [docCount, setDocCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [invite, setInvite] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const [prop, j, k, ph, d] = await Promise.all([
      db.from('properties').select('*, owner:profiles!properties_owner_id_fkey(full_name)').eq('id', id).single(),
      db
        .from('jobs')
        .select('id, type, status, due_on, assignee:profiles!jobs_assignee_id_fkey(full_name)')
        .eq('property_id', id)
        .order('due_on', { ascending: false }),
      db.from('keys').select('*').eq('property_id', id),
      db.from('photos').select('*', { count: 'exact', head: true }).eq('property_id', id),
      db.from('documents').select('*', { count: 'exact', head: true }).eq('property_id', id),
    ]);
    setP(prop.data as unknown as Property);
    setJobs((j.data as unknown as Job[]) ?? []);
    setKeys((k.data as Key[]) ?? []);
    setPhotoCount(ph.count ?? 0);
    setDocCount(d.count ?? 0);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const assign = async (managerId: string) => {
    setError(null);
    setSaved(null);
    const { error: err } = await getSupabase().rpc('assign_manager', { p_property: id, p_manager: managerId });
    if (err) setError(errorText(err));
    else {
      setSaved(p?.status === 'onboarding' ? 'Manager assigned and onboarding inspection booked.' : 'Manager assigned.');
      load();
    }
  };

  const setStatus = async (status: string) => {
    setError(null);
    const { error: err } = await getSupabase().from('properties').update({ status }).eq('id', id);
    if (err) setError(errorText(err));
    else load();
  };

  const createInvite = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(null);
    const { data: auth } = await getSupabase().auth.getUser();
    const { data, error: err } = await getSupabase()
      .from('tenant_invites')
      .insert({ property_id: id, name: String(f.get('name') || '') || null, phone: String(f.get('phone') || '') || null, created_by: auth.user?.id })
      .select('code')
      .single();
    if (err) setError(errorText(err));
    else setInvite(data.code as string);
  };

  if (!p) return <p>Loading…</p>;

  return (
    <>
      <p>
        <Link href="/properties">← Properties</Link>
      </p>
      <h1>{p.title ?? p.address_line}</h1>
      <dl className="facts">
        <dt>Address</dt>
        <dd>
          {p.address_line}, {p.area}, {p.city} {p.pincode}
        </dd>
        <dt>Owner</dt>
        <dd>
          <Link href={`/owners/${p.owner_id}`}>{p.owner?.full_name ?? 'Owner'}</Link>
        </dd>
        <dt>Home</dt>
        <dd>
          {humanize(p.property_type)}
          {p.bedrooms ? ` · ${p.bedrooms} BHK` : ''}
          {p.size_sqft ? ` · ${p.size_sqft} sq ft` : ''}
          {p.society_name ? ` · ${p.society_name}` : ''}
        </dd>
        <dt>Plan</dt>
        <dd>{humanize(p.plan)}</dd>
        <dt>Status</dt>
        <dd>
          <select aria-label="Status" value={p.status} onChange={(e) => setStatus(e.target.value)}>
            {['onboarding', 'vacant', 'listed', 'rented', 'offboarded'].map((st) => (
              <option key={st} value={st}>
                {humanize(st)}
              </option>
            ))}
          </select>
        </dd>
        <dt>Emergency limit</dt>
        <dd>₹{Number(p.emergency_limit_inr).toLocaleString('en-IN')}</dd>
        <dt>On file</dt>
        <dd>
          {photoCount} photos · {docCount} documents · {keys.length} key sets
        </dd>
      </dl>

      <h2>Field manager</h2>
      <div className="card stack">
        <ManagerPicker value={p.manager_id} onPick={assign} label="Field manager" />
        {saved && <p className="good">{saved}</p>}
        {error && <p className="error">{error}</p>}
      </div>

      <h2>Invite a tenant</h2>
      <form className="card stack" onSubmit={createInvite}>
        <span className="muted">After a showing, send the applicant a code. They enter it in the tenant app to apply.</span>
        <input name="name" placeholder="Applicant's name" />
        <input name="phone" placeholder="Applicant's phone" />
        <button type="submit">Create invite code</button>
        {invite && (
          <p className="good">
            Code <strong>{invite}</strong>, valid for 7 days. Message: &quot;Download the tenant app, sign in with your phone, and enter code {invite} to
            apply.&quot;
          </p>
        )}
      </form>

      <h2>Keys</h2>
      {keys.length === 0 ? (
        <p className="muted">No keys recorded.</p>
      ) : (
        <ul className="list">
          {keys.map((k) => (
            <li key={k.id}>
              {k.label}: <span className="muted">with {k.holder_name ?? 'staff'} since {day(k.held_since)}</span>
            </li>
          ))}
        </ul>
      )}

      <h2>Jobs</h2>
      {jobs.length === 0 ? (
        <p className="muted">No jobs yet. Assigning a manager books the onboarding inspection.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Job</th>
              <th>Due</th>
              <th>Status</th>
              <th>Field manager</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id}>
                <td>{humanize(j.type)}</td>
                <td>{day(j.due_on)}</td>
                <td>{humanize(j.status)}</td>
                <td>{j.assignee?.full_name ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

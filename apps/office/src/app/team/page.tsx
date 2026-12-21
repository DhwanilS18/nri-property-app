'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { UserRole } from '@nri/shared';
import { useStaff } from '@/components/OfficeShell';
import { getSupabase } from '@/lib/supabase';
import { errorText, humanize } from '@/lib/format';

interface Person {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  role: UserRole;
}

const ROLES: UserRole[] = ['owner', 'tenant', 'field', 'office', 'admin'];

/** Admins give people their staff role after they sign in once. */
export default function Team() {
  const me = useStaff();
  const [staff, setStaff] = useState<Person[]>([]);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Person[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getSupabase()
      .from('profiles')
      .select('id, full_name, phone, email, role')
      .in('role', ['field', 'office', 'admin'])
      .order('role')
      .then(({ data }) => setStaff((data as Person[]) ?? []));
  }, []);

  useEffect(load, [load]);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    const { data } = await getSupabase()
      .from('profiles')
      .select('id, full_name, phone, email, role')
      .or(`phone.ilike.%${q.replace(/[^0-9+]/g, '')}%,email.ilike.%${q.replace(/[,()%]/g, '')}%`)
      .limit(10);
    setFound((data as Person[]) ?? []);
  };

  const setRole = async (id: string, role: UserRole) => {
    setError(null);
    const { error: err } = await getSupabase().from('profiles').update({ role }).eq('id', id);
    if (err) setError(errorText(err));
    else {
      setFound(null);
      setQuery('');
      load();
    }
  };

  const isAdmin = me.role === 'admin';

  return (
    <>
      <h1>Team</h1>
      <p className="muted">
        Field managers and office staff sign in once with their phone or email, then an admin gives them their role here.
      </p>
      {error && <p className="error">{error}</p>}

      {isAdmin && (
        <form className="card stack" onSubmit={search}>
          <label>
            Find someone by phone or email
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="+91 98… or name@company.com" />
          </label>
          <button type="submit">Search</button>
          {found && found.length === 0 && <p className="muted">No one found. Ask them to sign in once first.</p>}
          {found?.map((p) => (
            <PersonRow key={p.id} person={p} editable onRole={setRole} />
          ))}
        </form>
      )}

      <h2>Staff</h2>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Phone</th>
            <th>Email</th>
            <th>Role</th>
          </tr>
        </thead>
        <tbody>
          {staff.map((p) => (
            <tr key={p.id}>
              <td>{p.full_name ?? '–'}</td>
              <td>{p.phone ?? '–'}</td>
              <td>{p.email ?? '–'}</td>
              <td>
                {isAdmin && p.id !== me.id ? (
                  <RoleSelect value={p.role} onChange={(r) => setRole(p.id, r)} />
                ) : (
                  humanize(p.role)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!isAdmin && <p className="muted">Only an admin can change roles.</p>}
    </>
  );
}

function PersonRow({ person, editable, onRole }: { person: Person; editable: boolean; onRole: (id: string, r: UserRole) => void }) {
  return (
    <div className="bar">
      <span>
        {person.full_name ?? 'No name'} <span className="muted">{person.phone ?? person.email}</span>
      </span>
      {editable && <RoleSelect value={person.role} onChange={(r) => onRole(person.id, r)} />}
    </div>
  );
}

function RoleSelect({ value, onChange }: { value: UserRole; onChange: (r: UserRole) => void }) {
  return (
    <select aria-label="Role" value={value} onChange={(e) => onChange(e.target.value as UserRole)}>
      {ROLES.map((r) => (
        <option key={r} value={r}>
          {humanize(r)}
        </option>
      ))}
    </select>
  );
}

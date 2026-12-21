'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';

interface Conversation {
  owner_id: string;
  owner_name: string | null;
  country: string | null;
  time_zone: string | null;
  last_at: string;
  last_body: string;
  unread_from_owner: number;
}

const theirTime = (tz: string | null) => {
  if (!tz) return '–';
  try {
    return new Date().toLocaleTimeString('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  } catch {
    return '–';
  }
};

/** O10, office side: every owner conversation, unanswered first. */
export default function Chats() {
  const [list, setList] = useState<Conversation[] | null>(null);

  useEffect(() => {
    const load = () =>
      getSupabase()
        .from('conversations')
        .select('*')
        .order('unread_from_owner', { ascending: false })
        .order('last_at', { ascending: false })
        .then(({ data }) => setList((data as Conversation[]) ?? []));
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, []);

  return (
    <>
      <h1>Messages</h1>
      {list === null ? (
        <p>Loading…</p>
      ) : list.length === 0 ? (
        <p className="muted">No messages yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Owner</th>
              <th>Last message</th>
              <th>When</th>
              <th>Their time now</th>
              <th>Unread</th>
            </tr>
          </thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.owner_id}>
                <td>
                  <Link href={`/chat/${c.owner_id}`}>{c.owner_name ?? 'Owner'}</Link> {c.country ? `(${c.country})` : ''}
                </td>
                <td>{c.last_body.length > 80 ? `${c.last_body.slice(0, 80)}…` : c.last_body}</td>
                <td>{new Date(c.last_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td>
                <td>{theirTime(c.time_zone)}</td>
                <td className={c.unread_from_owner > 0 ? 'bad' : ''}>{c.unread_from_owner || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

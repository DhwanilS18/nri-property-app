'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { errorText } from '@/lib/format';

interface Message {
  id: string;
  sender_id: string;
  body: string | null;
  created_at: string;
  read_at: string | null;
  sender: { full_name: string | null } | null;
}

/** One owner's conversation. Anyone in the office can reply. */
export default function Thread() {
  const { ownerId } = useParams<{ ownerId: string }>();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [owner, setOwner] = useState<string>('Owner');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const [{ data }, { data: o }] = await Promise.all([
      db
        .from('messages')
        .select('id, sender_id, body, created_at, read_at, sender:profiles!messages_sender_id_fkey(full_name)')
        .eq('owner_id', ownerId)
        .order('created_at')
        .limit(500),
      db.from('profiles').select('full_name').eq('id', ownerId).single(),
    ]);
    const list = (data as unknown as Message[]) ?? [];
    setMessages(list);
    setOwner(o?.full_name ?? 'Owner');
    const unread = list.filter((m) => m.sender_id === ownerId && !m.read_at).map((m) => m.id);
    if (unread.length) await db.from('messages').update({ read_at: new Date().toISOString() }).in('id', unread);
  }, [ownerId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!text.trim()) return;
    const { error: err } = await getSupabase().from('messages').insert({ owner_id: ownerId, body: text.trim() });
    if (err) return setError(errorText(err));
    setText('');
    load();
  };

  return (
    <>
      <p>
        <Link href="/chat">← Messages</Link> · <Link href={`/owners/${ownerId}`}>Owner record</Link>
      </p>
      <h1>{owner}</h1>
      {messages === null ? (
        <p>Loading…</p>
      ) : (
        <div className="chat">
          {messages.map((m) => (
            <div key={m.id} className={m.sender_id === ownerId ? 'msg theirs' : 'msg ours'}>
              <div className="who">
                {m.sender?.full_name ?? (m.sender_id === ownerId ? owner : 'Office')} ·{' '}
                {new Date(m.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              </div>
              <div>{m.body ?? 'File'}</div>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={send} className="composer">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Reply to the owner" aria-label="Reply" />
        <button type="submit" disabled={!text.trim()}>
          Send
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </>
  );
}

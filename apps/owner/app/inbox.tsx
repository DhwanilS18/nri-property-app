import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { Card, colors, getSupabase } from '@nri/mobile';

interface Note {
  id: string;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
  property_id: string | null;
}

/** Everything we've told the owner, newest first. */
export default function Inbox() {
  const [notes, setNotes] = useState<Note[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await getSupabase()
      .from('notifications')
      .select('id, title, body, link, read_at, created_at, property_id')
      .order('created_at', { ascending: false })
      .limit(50);
    setNotes((data as Note[]) ?? []);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const open = async (n: Note) => {
    if (!n.read_at) await getSupabase().from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id);
    const link = n.link ?? '';
    if (link.startsWith('/quote/') || link.startsWith('/report/') || link.startsWith('/shortlist/') ||
      link.startsWith('/statement/') || link.startsWith('/property/') || link.startsWith('/moveout/') ||
      link === '/invoices' || link === '/chat')
      router.push(link as never);
    else if (link.startsWith('/sign/')) router.push('/');
    else if (n.property_id) router.push(`/property/${n.property_id}`);
    else load();
  };

  return (
    <ScrollView contentContainerStyle={s.page}>
      {notes === null ? (
        <Text style={s.muted}>Loading…</Text>
      ) : notes.length === 0 ? (
        <Text style={s.muted}>No updates yet.</Text>
      ) : (
        notes.map((n) => (
          <Pressable key={n.id} onPress={() => open(n)} accessibilityRole="button">
            <Card tone={n.read_at ? undefined : 'info'}>
              <Text style={s.bold}>{n.title}</Text>
              <Text>{n.body}</Text>
              <Text style={s.muted}>{new Date(n.created_at).toLocaleString()}</Text>
            </Card>
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 10 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 12 },
});

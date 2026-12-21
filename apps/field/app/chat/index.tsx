import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Card, colors, getSupabase } from '@nri/mobile';

interface Conversation {
  owner_id: string;
  owner_name: string | null;
  time_zone: string | null;
  last_at: string;
  last_body: string;
  unread_from_owner: number;
}

/** The owners of my homes and their messages. */
export default function Conversations() {
  const [list, setList] = useState<Conversation[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      getSupabase()
        .from('conversations')
        .select('*')
        .order('last_at', { ascending: false })
        .then(({ data }) => setList((data as Conversation[]) ?? []));
    }, []),
  );

  const theirTime = (tz: string | null) => {
    if (!tz) return '';
    try {
      return ` · their time ${new Date().toLocaleTimeString('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit' })}`;
    } catch {
      return '';
    }
  };

  return (
    <ScrollView contentContainerStyle={s.page}>
      {list?.length === 0 && <Text style={s.muted}>No messages yet.</Text>}
      {list?.map((c) => (
        <Pressable key={c.owner_id} onPress={() => router.push(`/chat/${c.owner_id}`)} accessibilityRole="button">
          <Card tone={c.unread_from_owner > 0 ? 'warn' : undefined}>
            <View style={s.row}>
              <Text style={s.bold}>{c.owner_name ?? 'Owner'}</Text>
              {c.unread_from_owner > 0 && <Text style={s.badge}>{c.unread_from_owner} new</Text>}
            </View>
            <Text numberOfLines={1}>{c.last_body}</Text>
            <Text style={s.muted}>
              {new Date(c.last_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              {theirTime(c.time_zone)}
            </Text>
          </Card>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 13 },
  badge: { color: colors.warn, fontWeight: '700' },
});

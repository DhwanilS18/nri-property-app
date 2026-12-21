import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScrollViewInstance } from 'react-native';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useProfile } from './AppShell';
import { getSupabase } from './supabase';
import { Button, colors } from './ui';

interface Message {
  id: string;
  sender_id: string;
  body: string | null;
  created_at: string;
  read_at: string | null;
  sender: { full_name: string | null } | null;
}

/**
 * O10: one conversation per owner, shared by the owner, their managers and the
 * office. The owner app shows the owner's own; the field app shows one owner's.
 */
export function ChatThread({ ownerId, intro }: { ownerId: string; intro?: string }) {
  const me = useProfile();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const { data } = await db
      .from('messages')
      .select('id, sender_id, body, created_at, read_at, sender:profiles!messages_sender_id_fkey(full_name)')
      .eq('owner_id', ownerId)
      .order('created_at')
      .limit(200);
    const list = (data as unknown as Message[]) ?? [];
    setMessages(list);
    const unread = list.filter((m) => m.sender_id !== me.id && !m.read_at).map((m) => m.id);
    if (unread.length) await db.from('messages').update({ read_at: new Date().toISOString() }).in('id', unread);
  }, [me.id, ownerId]);

  // Check for replies every 15 seconds while the screen is open.
  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setSending(true);
    const { error } = await getSupabase().from('messages').insert({ owner_id: ownerId, body });
    setSending(false);
    if (!error) {
      setText('');
      load();
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <ScrollView
        ref={scroll}
        contentContainerStyle={s.page}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
      >
        {intro ? <Text style={s.muted}>{intro}</Text> : null}
        {messages?.length === 0 && <Text style={s.muted}>No messages yet.</Text>}
        {messages?.map((m) => {
          const mine = m.sender_id === me.id;
          return (
            <View key={m.id} style={[s.bubble, mine ? s.mine : s.theirs]}>
              {!mine && <Text style={s.name}>{m.sender?.full_name ?? (m.sender_id === ownerId ? 'Owner' : 'Your manager')}</Text>}
              <Text style={mine ? s.mineText : undefined}>{m.body ?? 'File'}</Text>
              <Text style={[s.time, mine && s.mineTime]}>
                {new Date(m.created_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              </Text>
            </View>
          );
        })}
      </ScrollView>
      <View style={s.composer}>
        <TextInput style={s.input} value={text} onChangeText={setText} placeholder="Write a message" multiline accessibilityLabel="Message" />
        <View style={{ width: 90 }}>
          <Button label="Send" onPress={send} busy={sending} disabled={!text.trim()} />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, gap: 8 },
  muted: { color: colors.muted, marginBottom: 8 },
  bubble: { maxWidth: '82%', borderRadius: 14, padding: 10, gap: 2 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.accent },
  theirs: { alignSelf: 'flex-start', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.line },
  mineText: { color: '#fff' },
  name: { fontSize: 12, fontWeight: '600', color: colors.accent },
  time: { fontSize: 11, color: colors.muted },
  mineTime: { color: '#dbe6f7' },
  composer: { flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1, borderColor: colors.line, backgroundColor: '#fff', alignItems: 'flex-end' },
  input: { flex: 1, borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 10, maxHeight: 120, fontSize: 16 },
});

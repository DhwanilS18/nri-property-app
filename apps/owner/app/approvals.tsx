import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { Card, colors, getSupabase } from '@nri/mobile';
import { inr } from '../src/format';

interface Waiting {
  id: string;
  total_inr: number;
  sent_at: string;
  repair: { category: string; description: string; urgent: boolean } | null;
  property: { title: string | null; address_line: string } | null;
}


export default function Approvals() {
  const [items, setItems] = useState<Waiting[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const { data } = await getSupabase()
      .from('quotes')
      .select('id, total_inr, sent_at, repair:repair_requests(category, description, urgent), property:properties(title, address_line)')
      .eq('status', 'sent')
      .order('sent_at');
    setItems((data as unknown as Waiting[]) ?? []);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <ScrollView
      contentContainerStyle={s.page}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      {items === null ? (
        <Text style={s.muted}>Loading…</Text>
      ) : items.length === 0 ? (
        <Card>
          <Text>Nothing is waiting for you. We'll notify you when a repair needs your approval.</Text>
        </Card>
      ) : (
        items.map((q) => (
          <Link key={q.id} href={`/quote/${q.id}`} asChild>
            <Pressable accessibilityRole="button">
              <Card tone={q.repair?.urgent ? 'warn' : undefined}>
                <Text style={s.title}>
                  {q.repair?.urgent ? 'Urgent: ' : ''}
                  {cap(q.repair?.category)} · {inr(q.total_inr)}
                </Text>
                <Text style={s.muted}>{q.property?.title ?? q.property?.address_line}</Text>
                <Text numberOfLines={2}>{q.repair?.description}</Text>
              </Card>
            </Pressable>
          </Link>
        ))
      )}
    </ScrollView>
  );
}

const cap = (s?: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Repair');

const s = StyleSheet.create({
  page: { padding: 20, gap: 12 },
  title: { fontSize: 16, fontWeight: '600' },
  muted: { color: colors.muted },
});

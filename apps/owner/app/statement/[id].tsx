import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Button, Card, colors, getSupabase } from '@nri/mobile';
import { inr } from '../../src/format';

interface Line {
  on_date: string | null;
  kind: 'rent' | 'tds' | 'repair' | 'fee';
  description: string;
  amount_inr: number;
  status: string;
}

const KIND: Record<Line['kind'], string> = { rent: 'Rent', tds: 'Tax (TDS)', repair: 'Repairs', fee: 'Our fees' };
const firstOfMonth = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1));
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** O9: rent received, TDS, approved repairs and our fees for one month. */
export default function Statement() {
  const params = useLocalSearchParams<{ id: string; month?: string }>();
  const [month, setMonth] = useState(() =>
    params.month && /^\d{4}-\d{2}$/.test(params.month) ? new Date(`${params.month}-01T00:00:00Z`) : firstOfMonth(new Date()),
  );
  const [lines, setLines] = useState<Line[] | null>(null);
  const [title, setTitle] = useState('');

  const load = useCallback(async () => {
    const db = getSupabase();
    const [{ data }, { data: p }] = await Promise.all([
      db.rpc('monthly_statement', { p_property: params.id, p_month: iso(month) }),
      db.from('properties').select('title, address_line').eq('id', params.id).single(),
    ]);
    setLines((data as Line[]) ?? []);
    setTitle(p?.title ?? p?.address_line ?? '');
  }, [params.id, month]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const shift = (n: number) => setMonth((m) => new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + n, 1)));
  const label = month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const counted = (lines ?? []).filter((l) => l.kind !== 'rent' || l.status === 'confirmed' || l.status === 'proof_uploaded');
  const net = counted.reduce((sum, l) => sum + Number(l.amount_inr), 0);

  const share = () => {
    const body = [
      `${title}: statement for ${label}`,
      ...(lines ?? []).map((l) => `${l.on_date ?? ''}  ${l.description}  ${inr(l.amount_inr)}`),
      `Net: ${inr(net)}`,
    ].join('\n');
    Share.share({ message: body });
  };

  return (
    <ScrollView contentContainerStyle={s.page}>
      <View style={s.months}>
        <Pressable onPress={() => shift(-1)} accessibilityRole="button" accessibilityLabel="Previous month">
          <Text style={s.arrow}>‹</Text>
        </Pressable>
        <Text style={s.title}>{label}</Text>
        <Pressable onPress={() => shift(1)} accessibilityRole="button" accessibilityLabel="Next month">
          <Text style={s.arrow}>›</Text>
        </Pressable>
      </View>
      <Text style={s.muted}>{title}</Text>

      {lines === null ? (
        <Text>Loading…</Text>
      ) : lines.length === 0 ? (
        <Text style={s.muted}>Nothing recorded for this month.</Text>
      ) : (
        (['rent', 'tds', 'repair', 'fee'] as const).map((k) => {
          const group = lines.filter((l) => l.kind === k);
          if (group.length === 0) return null;
          return (
            <Card key={k}>
              <Text style={s.bold}>{KIND[k]}</Text>
              {group.map((l, i) => (
                <View key={i} style={s.line}>
                  <View style={{ flex: 1 }}>
                    <Text>{l.description}</Text>
                    {k === 'rent' && l.status !== 'confirmed' && (
                      <Text style={s.warn}>{l.status === 'proof_uploaded' ? 'Tenant sent proof; we are checking' : 'Not paid yet'}</Text>
                    )}
                  </View>
                  <Text style={Number(l.amount_inr) < 0 ? s.out : s.in}>{inr(l.amount_inr)}</Text>
                </View>
              ))}
            </Card>
          );
        })
      )}

      <Card tone="info">
        <View style={s.line}>
          <Text style={s.bold}>Net for the month</Text>
          <Text style={s.bold}>{inr(net)}</Text>
        </View>
        <Text style={s.muted}>Rent goes straight to your account. TDS shows as a credit in your Form 26AS.</Text>
      </Card>
      <Button label="Share statement" kind="secondary" onPress={share} disabled={!lines?.length} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 48 },
  months: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { fontSize: 32, color: colors.accent, paddingHorizontal: 12 },
  title: { fontSize: 20, fontWeight: '700' },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  warn: { color: colors.warn, fontSize: 13 },
  line: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  in: { color: colors.good, fontWeight: '600' },
  out: { color: colors.ink },
});

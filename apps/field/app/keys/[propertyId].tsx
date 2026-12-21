import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, Card, ErrorText, Field, colors, getSupabase, useProfile } from '@nri/mobile';
import { shortDay } from '../../src/format';

interface Key {
  id: string;
  label: string;
  holder_id: string | null;
  holder_name: string | null;
  held_since: string;
  holder: { full_name: string | null } | null;
  key_events: { id: string; from_holder: string | null; to_holder: string; recorded_at: string }[];
}

/** F4: who holds which key, since when, and every hand-over. */
export default function Keys() {
  const { propertyId } = useLocalSearchParams<{ propertyId: string }>();
  const me = useProfile();
  const [keys, setKeys] = useState<Key[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [newLabel, setNewLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await getSupabase()
      .from('keys')
      .select('id, label, holder_id, holder_name, held_since, holder:profiles(full_name), key_events(id, from_holder, to_holder, recorded_at)')
      .eq('property_id', propertyId)
      .order('label');
    setKeys((data as unknown as Key[]) ?? []);
  }, [propertyId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const hand = async (key: Key, toMe: boolean) => {
    setError(null);
    const { error: err } = await getSupabase().rpc('hand_over_key', {
      p_key: key.id,
      p_to_holder: toMe ? me.id : null,
      p_to_name: toMe ? null : (names[key.id] ?? '').trim(),
    });
    if (err) setError(err.message);
    else {
      setNames((n) => ({ ...n, [key.id]: '' }));
      load();
    }
  };

  const add = async () => {
    setError(null);
    if (!newLabel.trim()) return setError('Name the key set, for example "Main door set 2".');
    const { error: err } = await getSupabase().from('keys').insert({ property_id: propertyId, label: newLabel.trim(), holder_id: me.id });
    if (err) setError(err.message);
    else {
      setNewLabel('');
      load();
    }
  };

  return (
    <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      {keys.length === 0 ? <Text style={s.muted}>No keys recorded for this home.</Text> : null}
      {keys.map((k) => (
        <Card key={k.id}>
          <Text style={s.bold}>{k.label}</Text>
          <Text>
            With {k.holder_id === me.id ? 'you' : (k.holder?.full_name ?? k.holder_name ?? 'unknown')} since {shortDay(k.held_since)}
          </Text>
          {k.holder_id !== me.id && <Button label="I have this key now" kind="secondary" onPress={() => hand(k, true)} />}
          <View style={s.row}>
            <TextInput
              style={s.input}
              placeholder="Give to (name)"
              value={names[k.id] ?? ''}
              onChangeText={(t) => setNames((n) => ({ ...n, [k.id]: t }))}
            />
            <Button label="Hand over" kind="secondary" onPress={() => hand(k, false)} />
          </View>
          {k.key_events.length > 0 && (
            <View style={{ gap: 2 }}>
              {[...k.key_events]
                .sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))
                .slice(0, 5)
                .map((e) => (
                  <Text key={e.id} style={s.muted}>
                    {shortDay(e.recorded_at)}: {e.from_holder ?? '?'} → {e.to_holder}
                  </Text>
                ))}
            </View>
          )}
        </Card>
      ))}
      <Field label="Add a key set you're holding" value={newLabel} onChangeText={setNewLabel} placeholder="Main door set 2" />
      <Button label="Add key set" kind="secondary" onPress={add} />
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, gap: 10, paddingBottom: 48 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 13 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { flex: 1, borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 10, backgroundColor: '#fff' },
});

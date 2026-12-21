import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { Button, Card, ErrorText, Field, colors, getSupabase } from '@nri/mobile';

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** T6: give notice and book the move-out check. */
export default function Notice() {
  const earliest = new Date(Date.now() + 30 * 864e5);
  const [date, setDate] = useState(iso(earliest));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const give = async () => {
    setError(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError('Write the date as YYYY-MM-DD.');
    setBusy(true);
    const { data, error: err } = await getSupabase().rpc('give_notice', { p_move_out_on: date });
    setBusy(false);
    if (err) return setError(err.message);
    setDone((data as { due_on: string }).due_on);
  };

  if (done) {
    return (
      <ScrollView contentContainerStyle={s.page}>
        <Card tone="info">
          <Text style={s.bold}>Notice recorded</Text>
          <Text>
            Your manager will check the home with you on{' '}
            {new Date(done).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}, compare it with the
            move-in report and return your deposit, less any approved deductions.
          </Text>
        </Card>
        <Button label="Done" onPress={() => router.back()} />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <Text>
        Your agreement needs one month's notice. Pick the day you will hand back the keys; we book the move-out check for that
        day.
      </Text>
      <Field label="Move-out date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" hint={`Earliest: ${iso(earliest)}`} />
      <Text style={s.muted}>Before you go: pay the last rent, clear the bills, and leave the home as you found it on move-in day.</Text>
      <ErrorText>{error}</ErrorText>
      <Button label="Give notice" onPress={give} busy={busy} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
});

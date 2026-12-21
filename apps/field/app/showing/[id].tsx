import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, ScrollView, Share, StyleSheet, Text } from 'react-native';
import { Button, Card, Chips, ErrorText, Field, colors, getSupabase } from '@nri/mobile';

interface Showing {
  id: string;
  status: string;
  scheduled_at: string | null;
  notes: string | null;
  outcome: string | null;
  lead_id: string | null;
  property: { title: string | null; address_line: string; area: string | null } | null;
  lead: { name: string; phone: string; status: string } | null;
}

const OUTCOMES = [
  { value: 'interested', label: 'Interested' },
  { value: 'not_interested', label: 'Not interested' },
  { value: 'no_show', label: 'Did not come' },
] as const;

/** F6: the showings log. Record how it went; invite an interested lead to apply. */
export default function ShowingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [job, setJob] = useState<Showing | null>(null);
  const [outcome, setOutcome] = useState<(typeof OUTCOMES)[number]['value'] | null>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const { data } = await getSupabase()
      .from('jobs')
      .select('id, status, scheduled_at, notes, outcome, lead_id, property:properties(title, address_line, area), lead:leads(name, phone, status)')
      .eq('id', id)
      .single();
    setJob(data as unknown as Showing);
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const finish = async () => {
    if (!outcome) return setError('Choose how it went.');
    setError(null);
    setBusy(true);
    const db = getSupabase();
    if (job?.status === 'scheduled') await db.from('jobs').update({ status: 'in_progress' }).eq('id', id);
    const { error: err } = await db.from('jobs').update({ status: 'done', outcome, notes: notes.trim() || null }).eq('id', id);
    setBusy(false);
    if (err) return setError(err.message);
    load();
  };

  const invite = async () => {
    if (!job?.lead_id) return;
    setBusy(true);
    const { data, error: err } = await getSupabase().rpc('invite_lead', { p_lead: job.lead_id });
    setBusy(false);
    if (err) return setError(err.message);
    const code = (data as { code: string }).code;
    Share.share({
      message: `Hi ${job.lead?.name ?? ''}, thanks for visiting ${job.property?.title ?? job.property?.address_line}. To apply, install the tenant app and enter this code: ${code}`,
    });
  };

  if (!job) return <Text style={{ padding: 20 }}>Loading…</Text>;

  return (
    <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <Card>
        <Text style={s.bold}>{job.property?.title ?? job.property?.address_line}</Text>
        <Text style={s.muted}>
          {job.scheduled_at
            ? new Date(job.scheduled_at).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
            : ''}
        </Text>
        {job.lead && (
          <>
            <Text>{job.lead.name}</Text>
            <Button label={`Call ${job.lead.phone}`} kind="secondary" onPress={() => Linking.openURL(`tel:${job.lead!.phone}`)} />
          </>
        )}
      </Card>

      {job.status === 'done' ? (
        <Card tone="info">
          <Text style={s.bold}>Recorded: {OUTCOMES.find((o) => o.value === job.outcome)?.label ?? 'Done'}</Text>
          {job.notes ? <Text>{job.notes}</Text> : null}
          {job.outcome === 'interested' && <Button label="Send the invite to apply" onPress={invite} busy={busy} />}
        </Card>
      ) : (
        <Card>
          <Chips label="How did it go?" options={OUTCOMES} value={outcome} onChange={setOutcome} />
          <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Family size, move-in date, questions" multiline />
          <ErrorText>{error}</ErrorText>
          <Button label="Save" onPress={finish} busy={busy} />
        </Card>
      )}
      <ErrorText>{job.status === 'done' ? error : null}</ErrorText>
      <Button label="Back to today's work" kind="secondary" onPress={() => router.back()} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 48 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
});

import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import type { ApprovalDecision } from '@nri/shared';
import { Button, Card, ErrorText, Field, colors, getSupabase } from '@nri/mobile';
import { inr } from '../../src/format';

interface Candidate {
  application_id: string;
  status: string;
  applicant_name: string | null;
  occupation: string | null;
  employer: string | null;
  household_size: number | null;
  rent_offered_inr: number | null;
  move_in_on: string | null;
  id_check: string | null;
  background_status: string | null;
  background_summary: string | null;
}

/** O4: the tenant shortlist with screening results; approve or turn down. */
export default function Shortlist() {
  const { propertyId } = useLocalSearchParams<{ propertyId: string }>();
  const [list, setList] = useState<Candidate[] | null>(null);
  const [questions, setQuestions] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await getSupabase().from('shortlist').select('*').eq('property_id', propertyId).order('status');
    setList((data as Candidate[]) ?? []);
  }, [propertyId]);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (c: Candidate, decision: ApprovalDecision) => {
    setError(null);
    const note = questions[c.application_id]?.trim();
    if (decision === 'question' && !note) return setError('Type your question first.');
    setBusy(`${c.application_id}-${decision}`);
    const { error: err } = await getSupabase().rpc('decide_application', {
      p_application: c.application_id,
      p_decision: decision,
      p_note: note || null,
    });
    setBusy(null);
    if (err) return setError(err.message);
    if (decision === 'approved') {
      Alert.alert('Tenant approved', 'Your manager will prepare the agreement for you both to sign.');
      router.back();
    } else load();
  };

  const confirmApprove = (c: Candidate) =>
    Alert.alert(`Approve ${c.applicant_name ?? 'this tenant'}?`, 'Nothing is signed until you both sign the agreement.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Approve', onPress: () => decide(c, 'approved') },
    ]);

  if (list === null) return <Text style={{ padding: 20 }}>Loading…</Text>;
  const open = list.filter((c) => c.status === 'shortlisted');

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        {open.length === 0 ? (
          <Card>
            <Text>No one is waiting for your decision. We'll notify you when a tenant passes our checks.</Text>
          </Card>
        ) : null}
        {open.map((c) => (
          <Card key={c.application_id}>
            <Text style={s.name}>{c.applicant_name ?? 'Applicant'}</Text>
            <Text>
              {c.occupation ?? '–'}
              {c.employer ? ` at ${c.employer}` : ''}
              {c.household_size ? ` · ${c.household_size} people` : ''}
            </Text>
            <Text>
              Offers {c.rent_offered_inr ? `${inr(c.rent_offered_inr)} a month` : 'the asking rent'}
              {c.move_in_on ? ` · moving in ${new Date(c.move_in_on).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}
            </Text>
            <Text style={s.check}>✓ ID check: {c.id_check ?? 'passed'}</Text>
            <Text style={c.background_status === 'passed' ? s.check : s.pending}>
              {c.background_status === 'passed' ? '✓' : '…'} Background check: {c.background_summary ?? c.background_status ?? 'in progress'}
            </Text>
            <Button label="Approve tenant" onPress={() => confirmApprove(c)} busy={busy === `${c.application_id}-approved`} />
            <Field
              label="Ask the manager a question"
              value={questions[c.application_id] ?? ''}
              onChangeText={(t) => setQuestions((q) => ({ ...q, [c.application_id]: t }))}
              placeholder="Do they have pets?"
            />
            <Button label="Send question" kind="secondary" onPress={() => decide(c, 'question')} busy={busy === `${c.application_id}-question`} />
            <Button label="Turn down" kind="secondary" onPress={() => decide(c, 'declined')} busy={busy === `${c.application_id}-declined`} />
          </Card>
        ))}
        <ErrorText>{error}</ErrorText>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 48 },
  name: { fontSize: 18, fontWeight: '700' },
  check: { color: colors.good },
  pending: { color: colors.warn },
});

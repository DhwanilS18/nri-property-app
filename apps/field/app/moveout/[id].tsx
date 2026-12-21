import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { Button, Card, Chips, ErrorText, Field, MoveOutReport, colors, getSupabase } from '@nri/mobile';

interface Issue {
  checklist_item_id: string;
  room: string;
  item: string;
  out_note: string | null;
  tenancy_id: string;
  property_id: string;
}

/** O8, manager side: propose deposit deductions for the owner to decide. */
export default function MoveOut() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [item, setItem] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    getSupabase()
      .from('move_comparison')
      .select('checklist_item_id, room, item, out_note, tenancy_id, property_id')
      .eq('move_out_job_id', id)
      .eq('out_condition', 'issue')
      .order('position')
      .then(({ data }) => setIssues((data as Issue[]) ?? []));
  }, [id]);

  const choose = (v: string) => {
    setItem(v);
    const it = issues.find((i) => i.checklist_item_id === v);
    if (it && !description) setDescription(`${it.room}: ${it.out_note ?? it.item}`);
  };

  const propose = async () => {
    setError(null);
    const amt = Number(amount);
    if (!description.trim() || !amt || amt <= 0) return setError('Say what it is for and how much.');
    const base = issues[0];
    if (!base) return setError('Mark the damaged items in the move-out inspection first.');
    setBusy(true);
    const { error: err } = await getSupabase()
      .from('deductions')
      .insert({
        tenancy_id: base.tenancy_id,
        property_id: base.property_id,
        move_out_job_id: id,
        checklist_item_id: item,
        description: description.trim(),
        amount_inr: amt,
      });
    setBusy(false);
    if (err) return setError(err.message);
    setDescription('');
    setAmount('');
    setItem(null);
    setVersion((v) => v + 1);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <Card>
          <Text style={s.bold}>Propose a deduction</Text>
          <Text style={s.muted}>Use rate-card prices. The owner approves or waives each one; the tenant sees the photos.</Text>
          {issues.length > 0 && (
            <Chips
              label="For which item"
              options={issues.map((i) => ({ value: i.checklist_item_id, label: i.room }))}
              value={item}
              onChange={choose}
            />
          )}
          <Field label="What for" value={description} onChangeText={setDescription} placeholder="Kitchen cabinet door replacement" />
          <Field label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="numeric" />
          <ErrorText>{error}</ErrorText>
          <Button label="Send to owner" onPress={propose} busy={busy} />
        </Card>
        <MoveOutReport key={version} jobId={id} canDecide={false} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 48 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
});

import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { decideQuote, type ApprovalDecision } from '@nri/shared';
import { Button, Card, ErrorText, Field, colors, getSupabase, signedUrl } from '@nri/mobile';
import { inr } from '../../src/format';

interface Quote {
  id: string;
  status: string;
  total_inr: number;
  note: string | null;
  sent_at: string | null;
  repair_request_id: string;
  repair: { category: string; description: string; urgent: boolean; created_at: string } | null;
  property: { title: string | null; address_line: string; emergency_limit_inr: number } | null;
  quote_lines: { id: string; description: string; quantity: number; unit_rate_inr: number; amount_inr: number }[];
}
interface Decision {
  id: string;
  decision: string;
  amount_inr: number | null;
  note: string | null;
  decided_at: string;
}

const STATUS_TEXT: Record<string, string> = {
  sent: 'Waiting for your decision',
  approved: 'You approved this quote',
  declined: 'You declined this quote',
  question: 'Your manager is answering your question',
};

export default function QuoteDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [q, setQ] = useState<Quote | null>(null);
  const [vendor, setVendor] = useState<string | null>(null);
  const [photos, setPhotos] = useState<{ id: string; url: string | null }[]>([]);
  const [history, setHistory] = useState<Decision[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<ApprovalDecision | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const { data } = await db
      .from('quotes')
      .select(
        'id, status, total_inr, note, sent_at, repair_request_id, repair:repair_requests(category, description, urgent, created_at), property:properties(title, address_line, emergency_limit_inr), quote_lines(id, description, quantity, unit_rate_inr, amount_inr)',
      )
      .eq('id', id)
      .single();
    const quote = data as unknown as Quote;
    setQ(quote);
    if (!quote) return;
    const [v, ph, h] = await Promise.all([
      db.from('quote_vendors').select('name, trade').eq('quote_id', id).maybeSingle(),
      db.from('photos').select('id, storage_path').eq('repair_request_id', quote.repair_request_id).limit(12),
      db.from('approvals').select('id, decision, amount_inr, note, decided_at').eq('subject_id', id).order('decided_at'),
    ]);
    setVendor(v.data ? `${v.data.name} (${v.data.trade})` : null);
    setHistory((h.data as Decision[]) ?? []);
    const list = (ph.data as { id: string; storage_path: string }[]) ?? [];
    setPhotos(await Promise.all(list.map(async (p) => ({ id: p.id, url: await signedUrl('photos', p.storage_path) }))));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (decision: ApprovalDecision) => {
    setError(null);
    if (decision === 'question' && !question.trim()) return setError('Type your question for the manager.');
    setBusy(decision);
    try {
      await decideQuote(getSupabase(), id, decision, decision === 'question' ? question.trim() : undefined);
      if (decision === 'approved') Alert.alert('Approved', 'Your manager will book the work and send you after photos.');
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your decision.');
    } finally {
      setBusy(null);
    }
  };

  const confirmDecline = () =>
    Alert.alert('Decline this quote?', 'The repair will not go ahead. You can ask a question instead.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => decide('declined') },
    ]);

  if (!q) return <Text style={{ padding: 20 }}>Loading…</Text>;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <Text style={s.muted}>{q.property?.title ?? q.property?.address_line}</Text>
        <Text style={s.title}>
          {q.repair?.urgent ? 'Urgent: ' : ''}
          {q.repair?.category ? q.repair.category.charAt(0).toUpperCase() + q.repair.category.slice(1) : 'Repair'}
        </Text>
        <Text>{q.repair?.description}</Text>

        {photos.length > 0 && (
          <View style={s.grid}>
            {photos.map((p) => (p.url ? <Image key={p.id} source={{ uri: p.url }} style={s.thumb} accessibilityLabel="Problem photo" /> : null))}
          </View>
        )}

        <Card>
          <Text style={s.bold}>Quote{vendor ? ` from ${vendor}` : ''}</Text>
          {q.quote_lines.map((l) => (
            <View key={l.id} style={s.line}>
              <Text style={{ flex: 1 }}>
                {l.description}
                {Number(l.quantity) !== 1 ? ` × ${Number(l.quantity)}` : ''}
              </Text>
              <Text>{inr(l.amount_inr)}</Text>
            </View>
          ))}
          <View style={[s.line, s.total]}>
            <Text style={s.bold}>Total</Text>
            <Text style={s.bold}>{inr(q.total_inr)}</Text>
          </View>
          <Text style={s.muted}>Rates are from our fixed rate card. Our coordination fee is 10% of the bill.</Text>
          {q.note ? <Text>Manager's note: {q.note}</Text> : null}
        </Card>

        {history.length > 0 && (
          <Card>
            <Text style={s.bold}>History</Text>
            {history.map((h) => (
              <Text key={h.id} style={s.muted}>
                {new Date(h.decided_at).toLocaleString()}: {h.decision}
                {h.note ? ` · "${h.note}"` : ''}
              </Text>
            ))}
          </Card>
        )}

        <Text style={s.status}>{STATUS_TEXT[q.status] ?? q.status}</Text>

        {q.status === 'sent' && (
          <>
            <Button label={`Approve ${inr(q.total_inr)}`} onPress={() => decide('approved')} busy={busy === 'approved'} />
            {asking ? (
              <>
                <Field label="Your question" value={question} onChangeText={setQuestion} multiline placeholder="Can it be repaired instead of replaced?" />
                <Button label="Send question" kind="secondary" onPress={() => decide('question')} busy={busy === 'question'} />
              </>
            ) : (
              <Button label="Ask a question" kind="secondary" onPress={() => setAsking(true)} />
            )}
            <Button label="Decline" kind="secondary" onPress={confirmDecline} busy={busy === 'declined'} />
          </>
        )}
        <ErrorText>{error}</ErrorText>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 48 },
  title: { fontSize: 22, fontWeight: '700' },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  status: { fontWeight: '600', color: colors.accent, textAlign: 'center', marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 104, height: 104, borderRadius: 8, backgroundColor: '#eee' },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  total: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8, marginTop: 4 },
});

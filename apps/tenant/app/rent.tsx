import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Card, ErrorText, Field, colors, extensionOf, getSupabase, uploadFile, useProfile } from '@nri/mobile';

interface RentRecord {
  id: string;
  tenancy_id: string;
  period: string;
  due_on: string;
  amount_inr: number;
  tds_inr: number;
  status: 'due' | 'late' | 'proof_uploaded' | 'confirmed';
  paid_on: string | null;
  payment_ref: string | null;
  proof_document_id: string | null;
}

const STATUS: Record<RentRecord['status'], string> = {
  due: 'Due',
  late: 'Overdue',
  proof_uploaded: 'Proof sent, being checked',
  confirmed: 'Confirmed',
};

const inr = (n: number) => `₹${Number(n).toLocaleString('en-IN')}`;
const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const month = (d: string) => new Date(d).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

/** T4: rent reminders and proof. Rent goes straight to the owner; we only record the proof. */
export default function Rent() {
  const me = useProfile();
  const [tenancy, setTenancy] = useState<{ id: string; property_id: string } | null>(null);
  const [records, setRecords] = useState<RentRecord[]>([]);

  const load = useCallback(async () => {
    const db = getSupabase();
    const { data: t } = await db
      .from('tenancies')
      .select('id, property_id')
      .eq('tenant_id', me.id)
      .in('status', ['active', 'notice', 'ended'])
      .order('start_on', { ascending: false })
      .limit(1);
    const current = t?.[0] ?? null;
    setTenancy(current);
    if (!current) return;
    const { data } = await db
      .from('rent_records')
      .select('*')
      .eq('tenancy_id', current.id)
      .order('period', { ascending: false })
      .limit(12);
    setRecords((data as RentRecord[]) ?? []);
  }, [me.id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!tenancy) return <Text style={{ padding: 20 }}>Rent shows here once you have moved in.</Text>;
  const open = records.filter((r) => r.status === 'due' || r.status === 'late');
  const rest = records.filter((r) => r.status !== 'due' && r.status !== 'late');

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <Text style={s.muted}>
          Pay rent straight to the owner's bank account as before. Then add the UPI reference or a receipt here so the owner
          sees it.
        </Text>
        {open.length === 0 && <Text style={s.muted}>Nothing to pay right now.</Text>}
        {open.map((r) => (
          <ProofForm key={r.id} record={r} propertyId={tenancy.property_id} onDone={load} />
        ))}
        <TdsHelp />
        {rest.length > 0 && <Text style={s.section}>History</Text>}
        {rest.map((r) => (
          <Card key={r.id}>
            <View style={s.row}>
              <Text style={s.bold}>{month(r.period)}</Text>
              <Text style={r.status === 'confirmed' ? s.good : s.muted}>{STATUS[r.status]}</Text>
            </View>
            <Text style={s.muted}>
              {inr(r.amount_inr)}
              {r.tds_inr > 0 ? ` (TDS ${inr(r.tds_inr)})` : ''}
              {r.paid_on ? ` · paid ${day(r.paid_on)}` : ''}
              {r.payment_ref ? ` · ref ${r.payment_ref}` : ''}
            </Text>
          </Card>
        ))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ProofForm({ record, propertyId, onDone }: { record: RentRecord; propertyId: string; onDone: () => void }) {
  const [ref, setRef] = useState('');
  const [tds, setTds] = useState('');
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
    if (!picked.canceled) setFile(picked.assets[0]);
  };

  const send = async () => {
    setError(null);
    if (!ref.trim() && !file) return setError('Add the UPI reference or a receipt.');
    const tdsAmount = tds ? Number(tds) : 0;
    if (Number.isNaN(tdsAmount) || tdsAmount < 0 || tdsAmount > record.amount_inr) return setError('Check the TDS amount.');
    setBusy(true);
    try {
      const db = getSupabase();
      let documentId: string | null = null;
      if (file) {
        const path = `${propertyId}/rent/${record.period}-${Date.now()}.${extensionOf(file.name)}`;
        await uploadFile('documents', path, file.uri, file.mimeType ?? 'application/octet-stream');
        const { data, error: err } = await db
          .from('documents')
          .insert({
            property_id: propertyId,
            tenancy_id: record.tenancy_id,
            kind: 'payment_proof',
            title: `Rent receipt, ${month(record.period)}`,
            storage_path: path,
          })
          .select('id')
          .single();
        if (err) throw err;
        documentId = data.id;
      }
      const { error: err } = await db
        .from('rent_records')
        .update({ payment_ref: ref.trim() || null, tds_inr: tdsAmount, proof_document_id: documentId })
        .eq('id', record.id);
      if (err) throw err;
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the proof.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card tone={record.status === 'late' ? 'warn' : 'info'}>
      <Text style={s.bold}>
        {month(record.period)}: {inr(record.amount_inr)}
      </Text>
      <Text>{record.status === 'late' ? `Overdue since ${day(record.due_on)}` : `Due ${day(record.due_on)}`}</Text>
      <Field label="UPI or bank reference" value={ref} onChangeText={setRef} placeholder="e.g. 402312345678" autoCapitalize="characters" />
      <Field
        label="TDS deducted (₹)"
        value={tds}
        onChangeText={setTds}
        keyboardType="numeric"
        placeholder="0"
        hint="Only if you deducted tax because the owner lives abroad."
      />
      <Button label={file ? `Receipt: ${file.name}` : 'Attach receipt (optional)'} kind="secondary" onPress={pick} />
      <ErrorText>{error}</ErrorText>
      <Button label="Send proof" onPress={send} busy={busy} />
    </Card>
  );
}

function TdsHelp() {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <Text style={s.bold} onPress={() => setOpen(!open)}>
        Paying rent to an owner who lives abroad? {open ? '▲' : '▼'}
      </Text>
      {open && (
        <Text style={s.muted}>
          Indian tax law asks tenants of NRI owners to deduct TDS from rent and pay it to the government. You need a TAN to do
          this. Your manager can help you apply and can share the owner's lower-deduction certificate if they have one. Enter
          the amount you deducted above so the owner's statement matches.
        </Text>
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12 },
  section: { fontSize: 17, fontWeight: '600', marginTop: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  good: { color: colors.good, fontWeight: '600' },
});

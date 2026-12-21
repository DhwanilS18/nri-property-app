import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { Button, Card, ErrorText, Field, colors, extensionOf, getSupabase, uploadFile, useProfile } from '@nri/mobile';

interface Application {
  id: string;
  status: string;
  occupation: string | null;
  employer: string | null;
  monthly_income_inr: number | null;
  household_size: number | null;
  rent_offered_inr: number | null;
  move_in_on: string | null;
  current_address: string | null;
  submitted_at: string | null;
  property: { title: string | null; address_line: string; area: string | null } | null;
}

const STATUS: Record<string, string> = {
  applied: 'Fill in your details and upload your ID',
  screening: 'We are checking your ID and references',
  shortlisted: 'The owner is reviewing your application',
  approved: 'Approved! Your manager will send the agreement',
  rejected: 'The owner chose another applicant this time',
};

/** T1: the applicant's details and ID upload. */
export default function Apply() {
  const me = useProfile();
  const [app, setApp] = useState<Application | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [hasId, setHasId] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const [{ data }, { count }] = await Promise.all([
      db
        .from('applications')
        .select('*, property:properties(title, address_line, area)')
        .eq('applicant_id', me.id)
        .not('status', 'in', '(withdrawn)')
        .order('created_at', { ascending: false })
        .limit(1),
      db.from('documents').select('*', { count: 'exact', head: true }).eq('profile_id', me.id).eq('kind', 'id_proof'),
    ]);
    const a = ((data as unknown as Application[]) ?? [])[0] ?? null;
    setApp(a);
    setHasId((count ?? 0) > 0);
    if (a) {
      setForm({
        occupation: a.occupation ?? '',
        employer: a.employer ?? '',
        income: a.monthly_income_inr ? String(a.monthly_income_inr) : '',
        household: a.household_size ? String(a.household_size) : '',
        rent: a.rent_offered_inr ? String(a.rent_offered_inr) : '',
        moveIn: a.move_in_on ?? '',
        address: a.current_address ?? '',
      });
    }
  }, [me.id]);

  useEffect(() => {
    load();
  }, [load]);

  const set = (k: string) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const uploadId = async () => {
    setError(null);
    const picked = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
    if (picked.canceled) return;
    const file = picked.assets[0];
    setBusy('id');
    try {
      const path = `profile/${me.id}/id_proof-${Date.now()}.${extensionOf(file.name)}`;
      await uploadFile('documents', path, file.uri, file.mimeType ?? 'application/octet-stream');
      const { error: err } = await getSupabase().from('documents').insert({ profile_id: me.id, kind: 'id_proof', title: file.name, storage_path: path });
      if (err) throw err;
      setHasId(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    if (!app) return;
    setError(null);
    if (!form.occupation?.trim()) return setError('Tell us your occupation.');
    if (form.moveIn && !/^\d{4}-\d{2}-\d{2}$/.test(form.moveIn)) return setError('Write the move-in date as YYYY-MM-DD.');
    if (!hasId) return setError('Upload your ID (Aadhaar, PAN or passport).');
    setBusy('save');
    const { error: err } = await getSupabase()
      .from('applications')
      .update({
        occupation: form.occupation.trim(),
        employer: form.employer?.trim() || null,
        monthly_income_inr: form.income ? Number(form.income) : null,
        household_size: form.household ? Number(form.household) : null,
        rent_offered_inr: form.rent ? Number(form.rent) : null,
        move_in_on: form.moveIn || null,
        current_address: form.address?.trim() || null,
        submitted_at: new Date().toISOString(),
      })
      .eq('id', app.id);
    setBusy(null);
    if (err) setError(err.message);
    else router.back();
  };

  if (!app) return <Text style={{ padding: 20 }}>Loading…</Text>;
  const editable = app.status === 'applied' || app.status === 'screening';

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>{app.property?.title ?? app.property?.address_line}</Text>
        <Text style={s.muted}>{app.property?.area}</Text>
        <Card tone="info">
          <Text style={s.bold}>{STATUS[app.status] ?? app.status}</Text>
          {app.submitted_at && editable ? <Text style={s.muted}>Submitted. You can still update your details.</Text> : null}
        </Card>
        {editable && (
          <>
            <Field label="Occupation" value={form.occupation} onChangeText={set('occupation')} />
            <Field label="Employer or business" value={form.employer} onChangeText={set('employer')} />
            <Field label="Monthly income (₹)" value={form.income} onChangeText={set('income')} keyboardType="number-pad" />
            <Field label="People who will live here" value={form.household} onChangeText={set('household')} keyboardType="number-pad" />
            <Field label="Rent you are offering (₹ a month)" value={form.rent} onChangeText={set('rent')} keyboardType="number-pad" />
            <Field label="Move-in date" value={form.moveIn} onChangeText={set('moveIn')} placeholder="2027-02-01" />
            <Field label="Current address" value={form.address} onChangeText={set('address')} multiline />
            <Card>
              <Text style={s.bold}>ID proof</Text>
              <Text style={s.muted}>{hasId ? 'Uploaded' : 'Aadhaar, PAN or passport. Only our office sees it.'}</Text>
              <Button label={hasId ? 'Upload another' : 'Upload ID'} kind={hasId ? 'secondary' : 'primary'} onPress={uploadId} busy={busy === 'id'} />
            </Card>
            <ErrorText>{error}</ErrorText>
            <Button label={app.submitted_at ? 'Update application' : 'Submit application'} onPress={submit} busy={busy === 'save'} />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 48 },
  title: { fontSize: 20, fontWeight: '700' },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
});

import * as DocumentPicker from 'expo-document-picker';
import { getCalendars } from 'expo-localization';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  Button,
  Card,
  Chips,
  ErrorText,
  Field,
  colors,
  extensionOf,
  getSupabase,
  uploadFile,
  useProfile,
} from '@nri/mobile';
import type { OwnerVerification } from '../src/types';

const COUNTRIES = [
  { value: 'US', label: 'USA' },
  { value: 'GB', label: 'UK' },
  { value: 'CA', label: 'Canada' },
  { value: 'AU', label: 'Australia' },
  { value: 'AE', label: 'UAE' },
  { value: 'SG', label: 'Singapore' },
  { value: 'NZ', label: 'New Zealand' },
  { value: 'IN', label: 'India (other state)' },
  { value: 'OTHER', label: 'Other' },
] as const;

type DocKind = 'id_proof' | 'pan';

export default function Verify() {
  const profile = useProfile();
  const [name, setName] = useState(profile.full_name ?? '');
  const [email, setEmail] = useState(profile.email ?? '');
  const [country, setCountry] = useState<string | null>(profile.country);
  const [otherCountry, setOtherCountry] = useState('');
  const [timeZone, setTimeZone] = useState(profile.time_zone ?? getCalendars()[0]?.timeZone ?? '');
  const [pan, setPan] = useState('');
  const [status, setStatus] = useState<OwnerVerification | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const knownCountry = COUNTRIES.some((c) => c.value === country);

  const loadStatus = async () => {
    const db = getSupabase();
    const [{ data: v }, { data: p }, { data: myPan }] = await Promise.all([
      db.from('owner_verification').select('*').eq('owner_id', profile.id).maybeSingle(),
      db.from('profiles').select('full_name, email, country, time_zone').eq('id', profile.id).single(),
      db.rpc('my_pan'),
    ]);
    setStatus(v as OwnerVerification | null);
    if (p) {
      setPan((myPan as string | null) ?? '');
      setName(p.full_name ?? '');
      setEmail(p.email ?? '');
      if (p.country) {
        if (COUNTRIES.some((c) => c.value === p.country)) setCountry(p.country);
        else {
          setCountry('OTHER');
          setOtherCountry(p.country);
        }
      }
      if (p.time_zone) setTimeZone(p.time_zone);
    }
  };

  useEffect(() => {
    loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveDetails = async () => {
    setError(null);
    const code = country === 'OTHER' ? otherCountry.trim().toUpperCase() : country;
    const panClean = pan.trim().toUpperCase();
    if (!name.trim()) return setError('Enter your full name as on your PAN.');
    if (!code || !/^[A-Z]{2}$/.test(code)) return setError('Choose your country, or type its 2-letter code (for example DE).');
    if (panClean && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panClean)) return setError('A PAN looks like ABCDE1234F.');
    setBusy('details');
    const { error: err } = await getSupabase()
      .from('profiles')
      .update({
        full_name: name.trim(),
        email: email.trim() || null,
        country: code,
        time_zone: timeZone.trim() || null,
        pan_number: panClean || null,
      })
      .eq('id', profile.id);
    setBusy(null);
    if (err) setError(err.message);
    else loadStatus();
  };

  const upload = async (kind: DocKind) => {
    setError(null);
    const picked = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
    if (picked.canceled) return;
    const file = picked.assets[0];
    setBusy(kind);
    try {
      const path = `profile/${profile.id}/${kind}-${Date.now()}.${extensionOf(file.name)}`;
      await uploadFile('documents', path, file.uri, file.mimeType ?? 'application/octet-stream');
      const { error: err } = await getSupabase()
        .from('documents')
        .insert({ profile_id: profile.id, kind, title: file.name, storage_path: path });
      if (err) throw err;
      await loadStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        {status?.verification_note ? (
          <Card tone="warn">
            <Text style={s.bold}>Our office asked you to fix this</Text>
            <Text>{status.verification_note}</Text>
          </Card>
        ) : null}
        {status?.status === 'verified' ? (
          <Card tone="info">
            <Text style={s.bold}>You're verified</Text>
          </Card>
        ) : null}

        <Text style={s.section}>About you</Text>
        <Field label="Full name (as on PAN)" value={name} onChangeText={setName} autoComplete="name" />
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
        <Chips label="Where do you live?" options={COUNTRIES} value={knownCountry ? country : null} onChange={setCountry} />
        {country === 'OTHER' && (
          <Field label="Country code" value={otherCountry} onChangeText={setOtherCountry} maxLength={2} autoCapitalize="characters" placeholder="DE" />
        )}
        <Field
          label="Your time zone"
          value={timeZone}
          onChangeText={setTimeZone}
          autoCapitalize="none"
          hint="Filled in from your phone. Your manager replies during your daytime."
        />
        <Field label="PAN" value={pan} onChangeText={setPan} autoCapitalize="characters" maxLength={10} placeholder="ABCDE1234F" />
        <Button label="Save details" onPress={saveDetails} busy={busy === 'details'} />

        <Text style={s.section}>Documents</Text>
        <DocRow
          title="ID proof"
          detail="Passport, OCI card or Aadhaar"
          done={!!status?.id_uploaded}
          onPress={() => upload('id_proof')}
          busy={busy === 'id_proof'}
        />
        <DocRow title="PAN card" detail="Photo or PDF" done={!!status?.pan_uploaded} onPress={() => upload('pan')} busy={busy === 'pan'} />

        <ErrorText>{error}</ErrorText>
        <Button label="Done" kind="secondary" onPress={() => router.back()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function DocRow({ title, detail, done, onPress, busy }: { title: string; detail: string; done: boolean; onPress: () => void; busy: boolean }) {
  return (
    <Card>
      <View style={s.docRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.bold}>{title}</Text>
          <Text style={s.muted}>{done ? 'Uploaded' : detail}</Text>
        </View>
        <View style={{ width: 120 }}>
          <Button label={done ? 'Replace' : 'Upload'} kind={done ? 'secondary' : 'primary'} onPress={onPress} busy={busy} />
        </View>
      </View>
    </Card>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 14, paddingBottom: 48 },
  section: { fontSize: 18, fontWeight: '600', marginTop: 8 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});

import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { Button, Card, Chips, ErrorText, colors, extensionOf, getSupabase, signedUrl, uploadFile } from '@nri/mobile';

interface Doc {
  id: string;
  kind: string;
  title: string;
  storage_path: string;
  created_at: string;
}

const GROUPS: { label: string; kinds: string[] }[] = [
  { label: 'Agreements', kinds: ['rent_agreement', 'management_agreement', 'authority_letter'] },
  { label: 'Police registration', kinds: ['police_registration'] },
  { label: 'Rent receipts', kinds: ['payment_proof'] },
  { label: 'Invoices', kinds: ['invoice'] },
  { label: 'Tax papers', kinds: ['tax'] },
  { label: 'Property papers and other', kinds: ['property_paper', 'other'] },
];
const ADD = [
  { value: 'tax', label: 'Tax paper' },
  { value: 'property_paper', label: 'Property paper' },
  { value: 'other', label: 'Other' },
] as const;

/** O11: every paper for one home in one place. */
export default function Vault() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [kind, setKind] = useState<(typeof ADD)[number]['value']>('tax');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await getSupabase()
      .from('vault')
      .select('id, kind, title, storage_path, created_at')
      .eq('home_id', id)
      .order('created_at', { ascending: false });
    setDocs((data as Doc[]) ?? []);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const open = async (d: Doc) => {
    const url = await signedUrl('documents', d.storage_path);
    if (url) Linking.openURL(url);
  };

  const add = async () => {
    setError(null);
    const picked = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
    if (picked.canceled) return;
    const file = picked.assets[0];
    setBusy(true);
    try {
      const path = `${id}/${kind}/${Date.now()}.${extensionOf(file.name, 'pdf')}`;
      await uploadFile('documents', path, file.uri, file.mimeType ?? 'application/octet-stream');
      const { error: err } = await getSupabase().from('documents').insert({ property_id: id, kind, title: file.name, storage_path: path });
      if (err) throw err;
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={s.page}>
      {docs === null && <Text>Loading…</Text>}
      {docs?.length === 0 && <Text style={s.muted}>No documents yet. Agreements and receipts appear here as they come in.</Text>}
      {GROUPS.map((g) => {
        const list = (docs ?? []).filter((d) => g.kinds.includes(d.kind));
        if (list.length === 0) return null;
        return (
          <Card key={g.label}>
            <Text style={s.bold}>{g.label}</Text>
            {list.map((d) => (
              <Pressable key={d.id} onPress={() => open(d)} accessibilityRole="link">
                <Text style={s.link}>
                  {d.title} <Text style={s.muted}>· {new Date(d.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</Text>
                </Text>
              </Pressable>
            ))}
          </Card>
        );
      })}
      <Card>
        <Chips label="Add a document" options={ADD} value={kind} onChange={setKind} />
        <ErrorText>{error}</ErrorText>
        <Button label="Choose file" onPress={add} busy={busy} />
      </Card>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 48 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  link: { color: colors.accent, paddingVertical: 4 },
});

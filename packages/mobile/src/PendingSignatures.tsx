import { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { getSupabase } from './supabase';
import { signedUrl } from './upload';
import { Button, Card, colors } from './ui';

interface Pending {
  id: string;
  status: string;
  sign_url: string | null;
  document: { id: string; title: string | null; kind: string; storage_path: string } | null;
}

/**
 * Documents waiting for the signed-in person's signature. "Sign" opens the
 * e-sign provider's page (Aadhaar e-sign) once the office has sent it.
 */
export function PendingSignatures({ refreshKey }: { refreshKey?: unknown }) {
  const [items, setItems] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data: auth } = await getSupabase().auth.getUser();
    if (!auth.user) return;
    const { data } = await getSupabase()
      .from('signatures')
      .select('id, status, sign_url, document:documents(id, title, kind, storage_path)')
      .eq('signer_id', auth.user.id)
      .in('status', ['pending', 'sent']);
    setItems((data as unknown as Pending[]) ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  if (items.length === 0) return null;

  const read = async (p: Pending) => {
    setError(null);
    const url = p.document ? await signedUrl('documents', p.document.storage_path) : null;
    if (url) Linking.openURL(url);
    else setError('Could not open the document. Pull down to refresh and try again.');
  };

  return (
    <Card tone="warn">
      <Text style={s.title}>{items.length === 1 ? '1 document to sign' : `${items.length} documents to sign`}</Text>
      {items.map((p) => (
        <View key={p.id} style={s.item}>
          <Text style={s.bold}>{p.document?.title ?? p.document?.kind.replaceAll('_', ' ') ?? 'Document'}</Text>
          <Button label="Read it" kind="secondary" onPress={() => read(p)} />
          {p.sign_url ? (
            <Button label="Sign with Aadhaar e-sign" onPress={() => Linking.openURL(p.sign_url!)} />
          ) : (
            <Text style={s.muted}>We'll send you a secure e-sign link by SMS. You can read the document now.</Text>
          )}
        </View>
      ))}
      {error ? <Text style={{ color: colors.bad }}>{error}</Text> : null}
    </Card>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 16, fontWeight: '600' },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  item: { gap: 6, marginTop: 6 },
});

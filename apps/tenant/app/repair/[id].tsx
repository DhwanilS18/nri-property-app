import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Card, colors, getSupabase, signedUrl } from '@nri/mobile';
import { REPAIR_STATUS } from '../../src/status';

interface Repair {
  id: string;
  category: string;
  description: string;
  urgent: boolean;
  status: string;
  created_at: string;
}

const STEPS = ['reported', 'quoting', 'awaiting_approval', 'approved', 'in_progress', 'done'];

/** Where a repair is, step by step, from reported to fixed. */
export default function RepairStatus() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [r, setR] = useState<Repair | null>(null);
  const [photos, setPhotos] = useState<{ id: string; phase: string; url: string | null }[]>([]);

  const load = useCallback(async () => {
    const db = getSupabase();
    const [rr, ph] = await Promise.all([
      db.from('repair_requests').select('id, category, description, urgent, status, created_at').eq('id', id).single(),
      db.from('photos').select('id, phase, storage_path, job_id').eq('repair_request_id', id).order('taken_at'),
    ]);
    setR(rr.data as Repair);
    const list = (ph.data as { id: string; phase: string; storage_path: string }[]) ?? [];
    setPhotos(await Promise.all(list.map(async (p) => ({ id: p.id, phase: p.phase, url: await signedUrl('photos', p.storage_path) }))));
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!r) return <Text style={{ padding: 20 }}>Loading…</Text>;
  const at = STEPS.indexOf(r.status);

  return (
    <ScrollView contentContainerStyle={s.page}>
      <Text style={s.title}>
        {r.urgent ? 'Urgent · ' : ''}
        {r.category.charAt(0).toUpperCase() + r.category.slice(1)}
      </Text>
      <Text>{r.description}</Text>

      <Card>
        {r.status === 'declined' || r.status === 'cancelled' ? (
          <Text>{REPAIR_STATUS[r.status]}. Your manager will be in touch.</Text>
        ) : (
          STEPS.map((step, i) => (
            <View key={step} style={s.step}>
              <View style={[s.dot, i <= at && s.dotOn]} />
              <Text style={i <= at ? s.bold : s.muted}>{REPAIR_STATUS[step]}</Text>
            </View>
          ))
        )}
      </Card>

      {photos.length > 0 && (
        <View style={s.grid}>
          {photos.map((p) => (p.url ? <Image key={p.id} source={{ uri: p.url }} style={s.thumb} accessibilityLabel={`${p.phase} photo`} /> : null))}
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12 },
  title: { fontSize: 22, fontWeight: '700' },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: colors.line },
  dotOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 96, height: 96, borderRadius: 8, backgroundColor: '#eee' },
});

import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Card, colors, getSupabase, signedUrl } from '@nri/mobile';
import { RateJob } from '../../src/RateJob';

interface Job {
  id: string;
  type: string;
  completed_at: string | null;
  started_at: string | null;
  property: { title: string | null; address_line: string } | null;
  assignee: { full_name: string | null } | null;
}
interface Item {
  id: string;
  position: number;
  room: string;
  item: string;
  condition: 'ok' | 'issue' | 'not_applicable' | null;
  note: string | null;
}
interface Photo {
  id: string;
  checklist_item_id: string | null;
  taken_at: string;
  latitude: number | null;
  longitude: number | null;
  url: string | null;
}

const TITLE: Record<string, string> = {
  onboarding_inspection: 'Onboarding report',
  quarterly_inspection: 'Quarterly inspection',
  vacant_inspection: 'Monthly check',
  move_in: 'Move-in report',
  move_out: 'Move-out report',
};

/** O7: an inspection report, room by room, with time- and place-stamped photos. */
export default function Report() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [job, setJob] = useState<Job | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);

  useEffect(() => {
    (async () => {
      const db = getSupabase();
      const [j, ci, ph] = await Promise.all([
        db
          .from('jobs')
          .select('id, type, completed_at, started_at, property:properties(title, address_line), assignee:profiles!jobs_assignee_id_fkey(full_name)')
          .eq('id', id)
          .single(),
        db.from('checklist_items').select('id, position, room, item, condition, note').eq('job_id', id).order('position'),
        db.from('photos').select('id, checklist_item_id, storage_path, taken_at, latitude, longitude').eq('job_id', id).order('taken_at'),
      ]);
      setJob(j.data as unknown as Job);
      setItems((ci.data as Item[]) ?? []);
      const list = (ph.data as (Omit<Photo, 'url'> & { storage_path: string })[]) ?? [];
      setPhotos(await Promise.all(list.map(async (p) => ({ ...p, url: await signedUrl('photos', p.storage_path, 3600) }))));
    })();
  }, [id]);

  const rooms = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const it of items) map.set(it.room, [...(map.get(it.room) ?? []), it]);
    return [...map.entries()];
  }, [items]);

  if (!job) return <Text style={{ padding: 20 }}>Loading…</Text>;
  const issues = items.filter((i) => i.condition === 'issue');

  return (
    <ScrollView contentContainerStyle={s.page}>
      <Stack.Screen options={{ title: TITLE[job.type] ?? 'Report' }} />
      <Text style={s.muted}>{job.property?.title ?? job.property?.address_line}</Text>
      <Text style={s.title}>{TITLE[job.type] ?? 'Report'}</Text>
      <Text style={s.muted}>
        {job.completed_at ? new Date(job.completed_at).toLocaleString() : 'In progress'}
        {job.assignee?.full_name ? ` · by ${job.assignee.full_name}` : ''}
      </Text>

      <Card tone={issues.length ? 'warn' : 'info'}>
        <Text style={s.bold}>
          {issues.length === 0 ? 'Everything looked fine' : `${issues.length} item${issues.length === 1 ? '' : 's'} need attention`}
        </Text>
        {issues.map((i) => (
          <Text key={i.id}>
            {i.room}: {i.item}
            {i.note ? `: ${i.note}` : ''}
          </Text>
        ))}
        {issues.length > 0 ? <Text style={s.muted}>Your manager will send a quote for anything that needs fixing.</Text> : null}
      </Card>

      <RateJob jobId={job.id} />

      {rooms.map(([room, list]) => (
        <View key={room} style={{ gap: 8 }}>
          <Text style={s.room}>{room}</Text>
          {list.map((it) => {
            const pics = photos.filter((p) => p.checklist_item_id === it.id);
            return (
              <Card key={it.id} tone={it.condition === 'issue' ? 'warn' : undefined}>
                <View style={s.row}>
                  <Text style={[s.bold, { flex: 1 }]}>{it.item}</Text>
                  <Text style={it.condition === 'issue' ? s.issue : s.ok}>
                    {it.condition === 'issue' ? 'Issue' : it.condition === 'ok' ? 'OK' : it.condition === 'not_applicable' ? 'N/A' : '–'}
                  </Text>
                </View>
                {it.note ? <Text>{it.note}</Text> : null}
                {pics.map((p) =>
                  p.url ? (
                    <View key={p.id}>
                      <Image source={{ uri: p.url }} style={s.photo} accessibilityLabel={`${room}: ${it.item}`} />
                      <Text style={s.stamp}>
                        {new Date(p.taken_at).toLocaleString()}
                        {p.latitude != null ? ` · ${p.latitude.toFixed(4)}, ${p.longitude?.toFixed(4)}` : ''}
                      </Text>
                    </View>
                  ) : null,
                )}
              </Card>
            );
          })}
        </View>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 48 },
  title: { fontSize: 22, fontWeight: '700' },
  room: { fontSize: 17, fontWeight: '700', marginTop: 8 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ok: { color: colors.good, fontWeight: '600' },
  issue: { color: colors.warn, fontWeight: '600' },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: 8, backgroundColor: '#eee' },
  stamp: { fontSize: 12, color: colors.muted, marginTop: 4 },
});

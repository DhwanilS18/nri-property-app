import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Chips, colors, getSupabase, signedUrl } from '@nri/mobile';
import { PLAN_LABEL, STATUS_LABEL, type PropertyRow } from '../../src/types';

interface Photo {
  id: string;
  storage_path: string;
  room: string | null;
  taken_at: string;
}
interface Job {
  id: string;
  type: string;
  status: string;
  due_on: string;
}

const NEXT_STEP: Record<string, string> = {
  onboarding: 'Next: your manager visits, photographs every room and sends you the onboarding report.',
  vacant: 'Your home is empty and checked every month.',
  listed: 'We are showing your home to tenants. You will approve the tenant before anything is signed.',
  rented: 'Your home is rented and inspected every quarter.',
};

export default function PropertyDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [p, setP] = useState<PropertyRow | null>(null);
  const [photos, setPhotos] = useState<(Photo & { url: string | null })[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [reports, setReports] = useState<(Job & { completed_at: string })[]>([]);

  const load = useCallback(async () => {
    const db = getSupabase();
    const [prop, ph, j, r] = await Promise.all([
      db.from('properties').select('*, manager:profiles!properties_manager_id_fkey(full_name, phone)').eq('id', id).single(),
      db.from('photos').select('id, storage_path, room, taken_at').eq('property_id', id).order('taken_at', { ascending: false }).limit(24),
      db.from('jobs').select('id, type, status, due_on').eq('property_id', id).in('status', ['scheduled', 'in_progress']).order('due_on'),
      db
        .from('jobs')
        .select('id, type, status, due_on, completed_at')
        .eq('property_id', id)
        .eq('status', 'done')
        .in('type', ['onboarding_inspection', 'quarterly_inspection', 'vacant_inspection', 'move_in', 'move_out'])
        .order('completed_at', { ascending: false }),
    ]);
    setReports((r.data as (Job & { completed_at: string })[]) ?? []);
    setP(prop.data as unknown as PropertyRow);
    setJobs((j.data as Job[]) ?? []);
    const list = (ph.data as Photo[]) ?? [];
    setPhotos(await Promise.all(list.map(async (x) => ({ ...x, url: await signedUrl('photos', x.storage_path) }))));
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!p) return <Text style={s.loading}>Loading…</Text>;

  return (
    <ScrollView contentContainerStyle={s.page}>
      <Stack.Screen options={{ title: p.title ?? 'Property' }} />
      <Text style={s.title}>{p.title ?? p.address_line}</Text>
      <Text style={s.muted}>
        {p.address_line}, {p.area}, {p.city} {p.pincode ?? ''}
      </Text>

      <Card tone="info">
        <Text style={s.bold}>{STATUS_LABEL[p.status] ?? p.status}</Text>
        <Text>{NEXT_STEP[p.status] ?? ''}</Text>
      </Card>

      <Card>
        <Text style={s.bold}>Your manager</Text>
        <Text>{p.manager?.full_name ?? 'Our office is assigning a manager for your area.'}</Text>
      </Card>

      {jobs.length > 0 && (
        <Card>
          <Text style={s.bold}>Coming up</Text>
          {jobs.map((j) => (
            <Text key={j.id}>
              {j.type.replaceAll('_', ' ')}: by {new Date(j.due_on).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
            </Text>
          ))}
        </Card>
      )}

      <Card>
        <Text style={s.bold}>Details</Text>
        <Text>
          {p.property_type.replaceAll('_', ' ')}
          {p.bedrooms ? ` · ${p.bedrooms} bedrooms` : ''}
          {p.size_sqft ? ` · ${p.size_sqft} sq ft` : ''}
        </Text>
        {p.society_name ? <Text>{p.society_name}</Text> : null}
        <Text>Plan: {p.plan ? PLAN_LABEL[p.plan] : 'Not chosen'}</Text>
      </Card>

      <EmergencyLimit propertyId={p.id} />

      <View style={s.buttons}>
        <View style={{ flex: 1 }}>
          <Button label="Statement" kind="secondary" onPress={() => router.push(`/statement/${p.id}`)} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label="Documents" kind="secondary" onPress={() => router.push(`/documents/${p.id}`)} />
        </View>
      </View>

      {reports.length > 0 && (
        <>
          <Text style={s.section}>Reports</Text>
          {reports.map((r) => (
            <Pressable
              key={r.id}
              onPress={() => router.push(r.type === 'move_out' ? `/moveout/${r.id}` : `/report/${r.id}`)}
              accessibilityRole="button"
            >
              <Card>
                <Text style={s.bold}>{r.type.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())}</Text>
                <Text style={s.muted}>{new Date(r.completed_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</Text>
              </Card>
            </Pressable>
          ))}
        </>
      )}

      <Text style={s.section}>Photos</Text>
      {photos.length === 0 ? (
        <Text style={s.muted}>No photos yet.</Text>
      ) : (
        <View style={s.grid}>
          {photos.map((ph) =>
            ph.url ? <Image key={ph.id} source={{ uri: ph.url }} style={s.thumb} accessibilityLabel={ph.room ?? 'Property photo'} /> : null,
          )}
        </View>
      )}
    </ScrollView>
  );
}

const LIMITS = [
  { value: '0', label: 'None' },
  { value: '2000', label: '₹2,000' },
  { value: '5000', label: '₹5,000' },
  { value: '10000', label: '₹10,000' },
] as const;

/** O6: urgent repairs up to this amount start at once; the owner is told after. */
function EmergencyLimit({ propertyId }: { propertyId: string }) {
  const [limit, setLimit] = useState<string | null>(null);
  useEffect(() => {
    getSupabase()
      .from('properties')
      .select('emergency_limit_inr')
      .eq('id', propertyId)
      .single()
      .then(({ data }) => setLimit(String(Number(data?.emergency_limit_inr ?? 0))));
  }, [propertyId]);
  const choose = async (v: string) => {
    const before = limit;
    setLimit(v);
    const { error } = await getSupabase().from('properties').update({ emergency_limit_inr: Number(v) }).eq('id', propertyId);
    if (error) setLimit(before);
  };
  if (limit === null) return null;
  return (
    <Card>
      <Chips label="Emergency limit" options={LIMITS} value={(LIMITS.some((l) => l.value === limit) ? limit : null) as never} onChange={choose} />
      <Text style={s.muted}>
        For urgent problems like a burst pipe, your manager can start repairs up to this amount without waiting for you, and
        sends you the bill and photos after.
      </Text>
    </Card>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 48 },
  loading: { padding: 20 },
  title: { fontSize: 24, fontWeight: '700' },
  section: { fontSize: 18, fontWeight: '600', marginTop: 8 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  buttons: { flexDirection: 'row', gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 104, height: 104, borderRadius: 8, backgroundColor: '#eee' },
});

import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Card, ErrorText, colors, getSupabase, signedUrl } from '@nri/mobile';
import { takeStampedPhoto } from '../../src/capture';
import { flushQueue, pendingFor, queuePhoto } from '../../src/queue';
import { usePhotoQueue } from '../../src/useQueue';
import { cap } from '../../src/format';

interface Job {
  id: string;
  property_id: string;
  repair_request_id: string;
  status: string;
  started_at: string | null;
  vendor: { name: string; phone: string } | null;
  repair: { category: string; description: string } | null;
}
interface Photo {
  id: string;
  phase: 'before' | 'after' | 'general';
  url: string | null;
}

/** F5: a vendor job from start to finish, with before and after photos. */
export default function VendorJob() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [job, setJob] = useState<Job | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waiting = usePhotoQueue();

  const load = useCallback(async () => {
    const db = getSupabase();
    const { data } = await db
      .from('jobs')
      .select('id, property_id, repair_request_id, status, started_at, vendor:vendors(name, phone), repair:repair_requests(category, description)')
      .eq('id', id)
      .single();
    const j = data as unknown as Job;
    setJob(j);
    if (!j) return;
    const { data: ph } = await db
      .from('photos')
      .select('id, phase, storage_path')
      .or(`job_id.eq.${j.id},repair_request_id.eq.${j.repair_request_id}`)
      .order('taken_at');
    const list = (ph as { id: string; phase: Photo['phase']; storage_path: string }[]) ?? [];
    setPhotos(await Promise.all(list.map(async (p) => ({ id: p.id, phase: p.phase, url: await signedUrl('photos', p.storage_path) }))));
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const act = async (label: string, fn: () => Promise<void>) => {
    setError(null);
    setBusy(label);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(null);
    }
  };

  const photo = (phase: 'before' | 'after') =>
    act(phase, async () => {
      if (!job) return;
      const shot = await takeStampedPhoto();
      if (shot) await queuePhoto(shot, { property_id: job.property_id, job_id: job.id, phase });
    });

  const setStatus = (status: 'in_progress' | 'done') =>
    act(status, async () => {
      if (status === 'done') {
        await flushQueue();
        if (pendingFor((r) => r.job_id === id).length > 0) {
          throw new Error('Some photos are still on the phone. Finish when you have signal.');
        }
      }
      const { error: err } = await getSupabase().from('jobs').update({ status }).eq('id', id);
      if (err) throw err;
      if (status === 'done') router.back();
    });

  if (!job) return <Text style={{ padding: 16 }}>Loading…</Text>;

  const queued = pendingFor((r) => r.job_id === job.id);
  const before = photos.filter((p) => p.phase === 'before');
  const after = photos.filter((p) => p.phase === 'after');
  const beforeCount = before.length + queued.filter((q) => q.row.phase === 'before').length;
  const afterCount = after.length + queued.filter((q) => q.row.phase === 'after').length;

  return (
    <ScrollView contentContainerStyle={s.page}>
      <Text style={s.title}>{cap(job.repair?.category)}</Text>
      <Text>{job.repair?.description}</Text>
      {job.vendor ? (
        <Card>
          <Text style={s.bold}>{job.vendor.name}</Text>
          <Text style={s.muted}>{job.vendor.phone}</Text>
        </Card>
      ) : null}

      {waiting > 0 ? (
        <Card tone="warn">
          <Text>
            {waiting} photo{waiting === 1 ? '' : 's'} saved on the phone, uploading when there is signal.
          </Text>
        </Card>
      ) : null}
      <PhotoRow title="Before" photos={before} />
      <Button label="Take a before photo" kind="secondary" onPress={() => photo('before')} busy={busy === 'before'} />

      {job.status === 'scheduled' && <Button label="Vendor has started" onPress={() => setStatus('in_progress')} busy={busy === 'in_progress'} />}

      {job.status === 'in_progress' && (
        <>
          <PhotoRow title="After" photos={after} />
          <Button label="Take an after photo" kind="secondary" onPress={() => photo('after')} busy={busy === 'after'} />
          <Button
            label="Job finished"
            onPress={() => setStatus('done')}
            busy={busy === 'done'}
            disabled={beforeCount === 0 || afterCount === 0}
          />
          {beforeCount === 0 || afterCount === 0 ? <Text style={s.muted}>Needs at least one before and one after photo.</Text> : null}
        </>
      )}
      {job.status === 'done' && (
        <Card tone="info">
          <Text>Finished. The owner has the before and after photos.</Text>
        </Card>
      )}
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}

function PhotoRow({ title, photos }: { title: string; photos: Photo[] }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.bold}>
        {title} ({photos.length})
      </Text>
      <View style={s.grid}>
        {photos.map((p) => (p.url ? <Image key={p.id} source={{ uri: p.url }} style={s.thumb} accessibilityLabel={`${title} photo`} /> : null))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, gap: 10, paddingBottom: 48 },
  title: { fontSize: 22, fontWeight: '700' },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 96, height: 96, borderRadius: 8, backgroundColor: '#eee' },
});

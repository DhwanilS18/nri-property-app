import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, Card, ErrorText, colors, getSupabase } from '@nri/mobile';
import { takeStampedPhoto } from '../../src/capture';
import { flushQueue, pendingFor, queuePhoto } from '../../src/queue';
import { usePhotoQueue } from '../../src/useQueue';
import { cap, shortDay } from '../../src/format';

interface Job {
  id: string;
  property_id: string;
  type: string;
  status: string;
  due_on: string;
  property: { title: string | null; address_line: string; area: string | null } | null;
}
interface Item {
  id: string;
  position: number;
  room: string;
  item: string;
  photo_required: boolean;
  condition: 'ok' | 'issue' | 'not_applicable' | null;
  note: string | null;
}

const CONDITIONS = [
  { value: 'ok', label: 'OK' },
  { value: 'issue', label: 'Issue' },
  { value: 'not_applicable', label: 'N/A' },
] as const;

/** F2 and F3: an inspection checklist, room by room, with stamped photos. */
export default function Inspection() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [job, setJob] = useState<Job | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [uploaded, setUploaded] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waiting = usePhotoQueue();

  const load = useCallback(async () => {
    const db = getSupabase();
    const [j, ci, ph] = await Promise.all([
      db.from('jobs').select('id, property_id, type, status, due_on, property:properties(title, address_line, area)').eq('id', id).single(),
      db.from('checklist_items').select('id, position, room, item, photo_required, condition, note').eq('job_id', id).order('position'),
      db.from('photos').select('checklist_item_id').eq('job_id', id),
    ]);
    setJob(j.data as unknown as Job);
    setItems((ci.data as Item[]) ?? []);
    const counts: Record<string, number> = {};
    for (const p of (ph.data as { checklist_item_id: string | null }[]) ?? []) {
      if (p.checklist_item_id) counts[p.checklist_item_id] = (counts[p.checklist_item_id] ?? 0) + 1;
    }
    setUploaded(counts);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const rooms = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const it of items) map.set(it.room, [...(map.get(it.room) ?? []), it]);
    return [...map.entries()];
  }, [items]);

  const photosFor = (itemId: string) => (uploaded[itemId] ?? 0) + pendingFor((r) => r.checklist_item_id === itemId).length;
  const missing = items.filter((it) => !it.condition || (it.photo_required && photosFor(it.id) === 0));

  const start = async () => {
    setBusy('start');
    const { error: err } = await getSupabase().from('jobs').update({ status: 'in_progress' }).eq('id', id);
    setBusy(null);
    if (err) setError(err.message);
    else load();
  };

  const setCondition = async (it: Item, condition: Item['condition']) => {
    setItems((all) => all.map((x) => (x.id === it.id ? { ...x, condition } : x)));
    const { error: err } = await getSupabase().from('checklist_items').update({ condition }).eq('id', it.id);
    if (err) setError(err.message);
  };

  const saveNote = async (it: Item, note: string) => {
    const { error: err } = await getSupabase().from('checklist_items').update({ note: note.trim() || null }).eq('id', it.id);
    if (err) setError(err.message);
  };

  const photo = async (it: Item) => {
    if (!job) return;
    setError(null);
    try {
      const shot = await takeStampedPhoto();
      if (!shot) return;
      await queuePhoto(shot, { property_id: job.property_id, job_id: job.id, checklist_item_id: it.id, room: it.room, phase: 'general' });
      await flushQueue();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the photo.');
    }
  };

  const finish = async () => {
    setError(null);
    setBusy('finish');
    try {
      await flushQueue();
      if (pendingFor((r) => r.job_id === id).length > 0) {
        throw new Error('Some photos are still on the phone. Submit when you have signal; nothing is lost.');
      }
      const { error: err } = await getSupabase().from('jobs').update({ status: 'done' }).eq('id', id);
      if (err) throw err;
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not submit.');
    } finally {
      setBusy(null);
    }
  };

  if (!job) return <Text style={{ padding: 16 }}>Loading…</Text>;

  return (
    <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: cap(job.type) }} />
      <Text style={s.title}>{job.property?.title ?? job.property?.address_line}</Text>
      <Text style={s.muted}>
        {job.property?.area} · due {shortDay(job.due_on)}
      </Text>
      <Button label="Keys for this home" kind="secondary" onPress={() => router.push(`/keys/${job.property_id}`)} />

      {waiting > 0 ? (
        <Card tone="warn">
          <Text>
            {waiting} photo{waiting === 1 ? '' : 's'} saved on the phone, uploading when there is signal.
          </Text>
        </Card>
      ) : null}

      {job.status === 'scheduled' ? (
        <Button label="Start inspection" onPress={start} busy={busy === 'start'} />
      ) : job.status === 'done' ? (
        <>
          <Card tone="info">
            <Text>Submitted. The owner has the report.</Text>
          </Card>
          {job.type === 'move_out' && (
            <Button label="Compare with move-in and propose deductions" onPress={() => router.push(`/moveout/${job.id}`)} />
          )}
        </>
      ) : null}

      {job.status === 'in_progress' &&
        rooms.map(([room, list]) => (
          <View key={room} style={s.room}>
            <Text style={s.roomName}>{room}</Text>
            {list.map((it) => {
              const n = photosFor(it.id);
              return (
                <Card key={it.id} tone={it.condition === 'issue' ? 'warn' : undefined}>
                  <Text style={s.bold}>{it.item}</Text>
                  <View style={s.row}>
                    {CONDITIONS.map((c) => (
                      <Pressable
                        key={c.value}
                        onPress={() => setCondition(it, c.value)}
                        style={[s.pill, it.condition === c.value && s.pillOn]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: it.condition === c.value }}
                      >
                        <Text style={it.condition === c.value ? s.pillTextOn : undefined}>{c.label}</Text>
                      </Pressable>
                    ))}
                    <Pressable onPress={() => photo(it)} style={s.camera} accessibilityRole="button" accessibilityLabel={`Photo of ${it.item}`}>
                      <Text style={s.cameraText}>📷 {n}</Text>
                    </Pressable>
                  </View>
                  {it.photo_required && n === 0 ? <Text style={s.need}>Photo needed</Text> : null}
                  {it.condition === 'issue' ? (
                    <TextInput
                      style={s.note}
                      placeholder="What's wrong?"
                      defaultValue={it.note ?? ''}
                      onEndEditing={(e) => saveNote(it, e.nativeEvent.text)}
                      multiline
                    />
                  ) : null}
                </Card>
              );
            })}
          </View>
        ))}

      {job.status === 'in_progress' && (
        <>
          {missing.length > 0 ? (
            <Text style={s.muted}>
              {missing.length} item{missing.length === 1 ? '' : 's'} still need a condition or a photo.
            </Text>
          ) : null}
          <Button label="Submit report to owner" onPress={finish} busy={busy === 'finish'} disabled={missing.length > 0} />
        </>
      )}
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, gap: 10, paddingBottom: 64 },
  title: { fontSize: 20, fontWeight: '700' },
  muted: { color: colors.muted },
  bold: { fontWeight: '600' },
  room: { gap: 8, marginTop: 8 },
  roomName: { fontSize: 17, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  pill: { borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: '#fff' },
  pillOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  pillTextOn: { color: '#fff', fontWeight: '600' },
  camera: { marginLeft: 'auto', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.accentSoft },
  cameraText: { color: colors.accent, fontWeight: '600' },
  need: { color: colors.warn, fontSize: 12 },
  note: { borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: 10, backgroundColor: '#fff', minHeight: 44 },
});

import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Button, Chips, ErrorText, Field, colors, getSupabase, uploadFile, useProfile } from '@nri/mobile';

const CATEGORIES = [
  { value: 'plumbing', label: 'Plumbing' },
  { value: 'electrical', label: 'Electrical' },
  { value: 'appliance', label: 'Appliance' },
  { value: 'carpentry', label: 'Doors and furniture' },
  { value: 'painting', label: 'Walls and paint' },
  { value: 'pest_control', label: 'Pests' },
  { value: 'other', label: 'Other' },
] as const;

interface Picked {
  uri: string;
  mimeType: string;
}

/** T3: report a problem with photos. */
export default function NewRepair() {
  const me = useProfile();
  const [tenancy, setTenancy] = useState<{ id: string; property_id: string } | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSupabase()
      .from('tenancies')
      .select('id, property_id')
      .eq('tenant_id', me.id)
      .in('status', ['signed', 'active', 'notice'])
      .limit(1)
      .then(({ data }) => setTenancy(data?.[0] ?? null));
  }, [me.id]);

  const add = async (from: 'camera' | 'library') => {
    setError(null);
    if (from === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return setError('Allow camera access in Settings, or choose photos instead.');
    }
    const result =
      from === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 6, quality: 0.7 });
    if (result.canceled) return;
    setPhotos((p) => [...p, ...result.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType ?? 'image/jpeg' }))].slice(0, 6));
  };

  const submit = async () => {
    setError(null);
    if (!tenancy) return setError('We could not find your home. Please contact your manager.');
    if (!category) return setError('Choose what kind of problem it is.');
    if (description.trim().length < 5) return setError('Describe the problem in a few words.');
    const db = getSupabase();
    setBusy('Sending…');
    try {
      const { data, error: err } = await db
        .from('repair_requests')
        .insert({ property_id: tenancy.property_id, tenancy_id: tenancy.id, category, description: description.trim(), urgent, reported_by: me.id })
        .select('id')
        .single();
      if (err) throw err;
      for (let i = 0; i < photos.length; i++) {
        setBusy(`Uploading photo ${i + 1} of ${photos.length}…`);
        const path = `${tenancy.property_id}/repairs/${data.id}/tenant-${Date.now()}-${i}.jpg`;
        await uploadFile('photos', path, photos[i].uri, photos[i].mimeType);
        const { error: pe } = await db.from('photos').insert({
          property_id: tenancy.property_id,
          repair_request_id: data.id,
          phase: 'before',
          storage_path: path,
          taken_at: new Date().toISOString(),
        });
        if (pe) throw pe;
      }
      router.replace(`/repair/${data.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <Chips label="What's the problem?" options={CATEGORIES} value={category} onChange={setCategory} />
        <Field
          label="Describe it"
          value={description}
          onChangeText={setDescription}
          multiline
          placeholder="Kitchen tap is leaking under the sink"
        />
        <View style={s.urgent}>
          <View style={{ flex: 1 }}>
            <Text style={s.bold}>Urgent</Text>
            <Text style={s.muted}>Water leaking, no power, or a safety risk</Text>
          </View>
          <Switch value={urgent} onValueChange={setUrgent} accessibilityLabel="Urgent" />
        </View>
        <Text style={s.bold}>Photos</Text>
        <View style={s.grid}>
          {photos.map((p, i) => (
            <Pressable key={p.uri} onLongPress={() => setPhotos((all) => all.filter((_, j) => j !== i))}>
              <Image source={{ uri: p.uri }} style={s.thumb} accessibilityLabel={`Photo ${i + 1}`} />
            </Pressable>
          ))}
        </View>
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Button label="Take photo" kind="secondary" onPress={() => add('camera')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="Choose photos" kind="secondary" onPress={() => add('library')} />
          </View>
        </View>
        <ErrorText>{error}</ErrorText>
        {busy ? <Text style={s.muted}>{busy}</Text> : null}
        <Button label="Send to my manager" onPress={submit} busy={busy !== null} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 14, paddingBottom: 48 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  urgent: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', padding: 12, borderRadius: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 96, height: 96, borderRadius: 8, backgroundColor: '#eee' },
  row: { flexDirection: 'row', gap: 10 },
});

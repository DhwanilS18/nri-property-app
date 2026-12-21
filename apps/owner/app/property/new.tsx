import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Chips, ErrorText, Field, colors, getSupabase, uploadFile, useProfile } from '@nri/mobile';

const TYPES = [
  { value: 'apartment', label: 'Apartment' },
  { value: 'independent_house', label: 'House' },
  { value: 'villa', label: 'Villa' },
  { value: 'row_house', label: 'Row house' },
  { value: 'other', label: 'Other' },
] as const;

const PLANS = [
  { value: 'rent_and_manage', label: 'Rent and Manage: 9% of rent' },
  { value: 'home_care', label: 'Home Care: for an empty home' },
] as const;

type PropertyType = (typeof TYPES)[number]['value'];
type Plan = (typeof PLANS)[number]['value'];

interface Picked {
  uri: string;
  mimeType: string;
  takenAt: string;
}

export default function AddProperty() {
  const profile = useProfile();
  const [title, setTitle] = useState('');
  const [address, setAddress] = useState('');
  const [area, setArea] = useState('');
  const [pincode, setPincode] = useState('');
  const [society, setSociety] = useState('');
  const [type, setType] = useState<PropertyType>('apartment');
  const [bedrooms, setBedrooms] = useState('');
  const [size, setSize] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [keyHolder, setKeyHolder] = useState('');
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pickPhotos = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 20,
      quality: 0.7,
      exif: true,
    });
    if (result.canceled) return;
    const now = new Date().toISOString();
    setPhotos((p) => [
      ...p,
      ...result.assets.map((a) => ({
        uri: a.uri,
        mimeType: a.mimeType ?? 'image/jpeg',
        takenAt: exifDate(a.exif) ?? now,
      })),
    ]);
  };

  const save = async () => {
    setError(null);
    if (!address.trim()) return setError('Enter the address.');
    if (!area.trim()) return setError('Enter the area, for example Satellite or Bopal.');
    if (pincode && !/^\d{6}$/.test(pincode.trim())) return setError('A pincode has 6 digits.');
    if (!plan) return setError('Choose a plan.');

    const db = getSupabase();
    setBusy('Saving the property…');
    try {
      const { data: prop, error: err } = await db
        .from('properties')
        .insert({
          owner_id: profile.id,
          title: title.trim() || null,
          address_line: address.trim(),
          area: area.trim(),
          pincode: pincode.trim() || null,
          society_name: society.trim() || null,
          property_type: type,
          bedrooms: bedrooms ? Number(bedrooms) : null,
          size_sqft: size ? Number(size) : null,
          plan,
        })
        .select('id')
        .single();
      if (err) throw err;

      for (let i = 0; i < photos.length; i++) {
        setBusy(`Uploading photo ${i + 1} of ${photos.length}…`);
        const ph = photos[i];
        const path = `${prop.id}/owner/${Date.now()}-${i}.jpg`;
        await uploadFile('photos', path, ph.uri, ph.mimeType);
        const { error: pe } = await db
          .from('photos')
          .insert({ property_id: prop.id, phase: 'general', storage_path: path, taken_at: ph.takenAt });
        if (pe) throw pe;
      }

      if (keyHolder.trim()) {
        const { error: ke } = await db
          .from('keys')
          .insert({ property_id: prop.id, label: 'Main door', holder_name: keyHolder.trim() });
        if (ke) throw ke;
      }

      router.replace(`/property/${prop.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <Text style={s.section}>Where is it?</Text>
        <Field label="Name for this home (optional)" value={title} onChangeText={setTitle} placeholder="Satellite flat" />
        <Field label="Flat or house number, building, street" value={address} onChangeText={setAddress} />
        <Field label="Area" value={area} onChangeText={setArea} placeholder="Satellite" />
        <Field label="Pincode" value={pincode} onChangeText={setPincode} keyboardType="number-pad" maxLength={6} />
        <Field label="Society name (optional)" value={society} onChangeText={setSociety} />

        <Text style={s.section}>About the home</Text>
        <Chips label="Type" options={TYPES} value={type} onChange={setType} />
        <View style={s.twoCol}>
          <View style={{ flex: 1 }}>
            <Field label="Bedrooms" value={bedrooms} onChangeText={setBedrooms} keyboardType="number-pad" maxLength={2} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Size (sq ft)" value={size} onChangeText={setSize} keyboardType="number-pad" maxLength={6} />
          </View>
        </View>

        <Text style={s.section}>Photos</Text>
        <Text style={s.muted}>Add any photos you have. Your manager takes dated photos of every room at the first visit.</Text>
        <View style={s.grid}>
          {photos.map((p, i) => (
            <Pressable key={p.uri} onLongPress={() => setPhotos((all) => all.filter((_, j) => j !== i))}>
              <Image source={{ uri: p.uri }} style={s.thumb} accessibilityLabel={`Photo ${i + 1}`} />
            </Pressable>
          ))}
        </View>
        <Button label="Choose photos" kind="secondary" onPress={pickPhotos} />

        <Text style={s.section}>Keys</Text>
        <Field
          label="Who has the keys now? (optional)"
          value={keyHolder}
          onChangeText={setKeyHolder}
          placeholder="My brother in Navrangpura"
          hint="Your manager collects them at the first visit."
        />

        <Text style={s.section}>Plan</Text>
        <Chips label="How should we look after it?" options={PLANS} value={plan} onChange={setPlan} />
        <Card tone="info">
          <Text style={s.muted}>You'll sign the management agreement before we start. Prices are plus 18% GST.</Text>
        </Card>

        <ErrorText>{error}</ErrorText>
        {busy ? <Text style={s.muted}>{busy}</Text> : null}
        <Button label="Add property" onPress={save} busy={busy !== null} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Reads the capture time from a photo's EXIF data, when the phone kept it. */
function exifDate(exif: Record<string, unknown> | null | undefined): string | null {
  const raw = exif?.DateTimeOriginal ?? exif?.DateTime;
  if (typeof raw !== 'string') return null;
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(raw);
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 14, paddingBottom: 48 },
  section: { fontSize: 18, fontWeight: '600', marginTop: 8 },
  muted: { color: colors.muted },
  twoCol: { flexDirection: 'row', gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 96, height: 96, borderRadius: 8, backgroundColor: '#eee' },
});

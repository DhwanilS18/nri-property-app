import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { getSupabase, uploadFile } from '@nri/mobile';

export interface StampedPhoto {
  uri: string;
  mimeType: string;
  takenAt: string;
  latitude: number | null;
  longitude: number | null;
}

/** Opens the camera and records when and where the photo was taken. */
export async function takeStampedPhoto(): Promise<StampedPhoto | null> {
  const cam = await ImagePicker.requestCameraPermissionsAsync();
  if (!cam.granted) throw new Error('Allow camera access in Settings to take job photos.');
  const loc = await Location.requestForegroundPermissionsAsync();

  const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 });
  if (shot.canceled) return null;
  const takenAt = new Date().toISOString();

  let latitude: number | null = null;
  let longitude: number | null = null;
  if (loc.granted) {
    const pos =
      (await Location.getLastKnownPositionAsync({ maxAge: 120_000 })) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    latitude = pos?.coords.latitude ?? null;
    longitude = pos?.coords.longitude ?? null;
  }
  const a = shot.assets[0];
  return { uri: a.uri, mimeType: a.mimeType ?? 'image/jpeg', takenAt, latitude, longitude };
}

/** Uploads a stamped photo and records it against a job or repair. */
export async function saveJobPhoto(
  photo: StampedPhoto,
  target: { propertyId: string; jobId?: string; repairRequestId?: string; phase: 'before' | 'after' | 'general'; room?: string },
): Promise<void> {
  const folder = target.jobId ? `jobs/${target.jobId}` : `repairs/${target.repairRequestId}`;
  const path = `${target.propertyId}/${folder}/${target.phase}-${Date.now()}.jpg`;
  await uploadFile('photos', path, photo.uri, photo.mimeType);
  const { error } = await getSupabase().from('photos').insert({
    property_id: target.propertyId,
    job_id: target.jobId ?? null,
    repair_request_id: target.repairRequestId ?? null,
    phase: target.phase,
    room: target.room ?? null,
    storage_path: path,
    taken_at: photo.takenAt,
    latitude: photo.latitude,
    longitude: photo.longitude,
  });
  if (error) throw error;
}

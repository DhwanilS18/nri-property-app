import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';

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

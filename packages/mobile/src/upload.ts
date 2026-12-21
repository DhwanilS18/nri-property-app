import { getSupabase } from './supabase';

export type Bucket = 'photos' | 'documents';

/**
 * Uploads a local file (from the camera, photo library or document picker)
 * to a private bucket. Paths start with the property id, or
 * 'profile/<user id>' for personal ID documents.
 */
export async function uploadFile(bucket: Bucket, path: string, uri: string, contentType: string): Promise<string> {
  const body = await (await fetch(uri)).arrayBuffer();
  const { error } = await getSupabase().storage.from(bucket).upload(path, body, { contentType, upsert: false });
  if (error) throw error;
  return path;
}

/** A short-lived link to show a private photo or open a document. */
export async function signedUrl(bucket: Bucket, path: string, seconds = 600): Promise<string | null> {
  const { data } = await getSupabase().storage.from(bucket).createSignedUrl(path, seconds);
  return data?.signedUrl ?? null;
}

export function extensionOf(nameOrUri: string, fallback = 'jpg'): string {
  const m = /\.([a-z0-9]{2,5})(?:\?|$)/i.exec(nameOrUri);
  return (m?.[1] ?? fallback).toLowerCase();
}

'use client';
import { getSupabase } from './supabase';

/** Uploads a file to a private bucket and returns its path. */
export async function uploadToBucket(bucket: 'documents' | 'photos', path: string, file: File): Promise<string> {
  const { error } = await getSupabase().storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}

export async function openFile(bucket: 'documents' | 'photos', path: string) {
  const { data, error } = await getSupabase().storage.from(bucket).createSignedUrl(path, 300);
  if (error) throw error;
  window.open(data.signedUrl, '_blank', 'noopener');
}

export const ext = (name: string) => (/\.([a-z0-9]{2,5})$/i.exec(name)?.[1] ?? 'pdf').toLowerCase();

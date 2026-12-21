import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { getSupabase, uploadFile } from '@nri/mobile';
import type { StampedPhoto } from './capture';

/**
 * Photos are saved on the phone first and uploaded when there is signal, so
 * an inspection in a basement or lift never loses a photo. The queue lives in
 * the app's own storage and survives the app being closed.
 */

export interface PhotoRow {
  property_id: string;
  job_id?: string | null;
  checklist_item_id?: string | null;
  repair_request_id?: string | null;
  phase: 'before' | 'after' | 'general';
  room?: string | null;
}

interface Pending {
  id: string; // also the photo row's id, so a retry never adds it twice
  file: string; // local copy
  path: string; // storage path
  mimeType: string;
  row: PhotoRow & { taken_at: string; latitude: number | null; longitude: number | null };
}

const KEY = 'field.photo-queue.v1';
const listeners = new Set<(n: number) => void>();
let flushing: Promise<void> | null = null;

const read = (): Pending[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Pending[];
  } catch {
    return [];
  }
};
const write = (items: Pending[]) => {
  localStorage.setItem(KEY, JSON.stringify(items));
  listeners.forEach((l) => l(items.length));
};

export const pendingCount = () => read().length;
export const pendingFor = (pred: (row: PhotoRow) => boolean) => read().filter((p) => pred(p.row));

export function onQueueChange(listener: (n: number) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Keeps the photo on the phone and queues it for upload. */
export async function queuePhoto(photo: StampedPhoto, row: PhotoRow): Promise<void> {
  const id = randomUUID();
  const dir = new Directory(Paths.document, 'pending-photos');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const dest = new File(dir, `${id}.jpg`);
  await Promise.resolve(new File(photo.uri).copy(dest));

  const folder = row.job_id ? `jobs/${row.job_id}` : `repairs/${row.repair_request_id}`;
  write([
    ...read(),
    {
      id,
      file: dest.uri,
      path: `${row.property_id}/${folder}/${row.phase}-${id}.jpg`,
      mimeType: photo.mimeType,
      row: { ...row, taken_at: photo.takenAt, latitude: photo.latitude, longitude: photo.longitude },
    },
  ]);
  void flushQueue();
}

/** Uploads whatever is waiting. Safe to call often; runs one at a time. */
export function flushQueue(): Promise<void> {
  if (!flushing) {
    flushing = (async () => {
      for (const item of read()) {
        try {
          await upload(item);
          const f = new File(item.file);
          if (f.exists) f.delete();
          write(read().filter((p) => p.id !== item.id));
        } catch {
          // No signal or a server error: keep it and try again later.
          break;
        }
      }
    })().finally(() => {
      flushing = null;
    });
  }
  return flushing;
}

async function upload(item: Pending) {
  const db = getSupabase();
  try {
    await uploadFile('photos', item.path, item.file, item.mimeType);
  } catch (e) {
    // Uploaded on an earlier try that lost its connection before the reply.
    if (!/already exists|Duplicate/i.test(String((e as Error)?.message))) throw e;
  }
  const { error } = await db.from('photos').insert({ id: item.id, storage_path: item.path, ...item.row });
  if (error && error.code !== '23505') throw error;
}

'use client';

import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';

export interface FieldManager {
  id: string;
  full_name: string | null;
  homes: number;
  open_jobs: number;
}

/** A select of field managers showing each one's homes and open jobs. */
export function ManagerPicker({
  value,
  onPick,
  label,
}: {
  value: string | null;
  onPick: (id: string) => void;
  label: string;
}) {
  const [managers, setManagers] = useState<FieldManager[]>([]);
  useEffect(() => {
    getSupabase()
      .from('field_workload')
      .select('*')
      .order('homes')
      .then(({ data }) => setManagers((data as FieldManager[]) ?? []));
  }, []);

  return (
    <select aria-label={label} value={value ?? ''} onChange={(e) => e.target.value && onPick(e.target.value)}>
      <option value="">Choose a field manager…</option>
      {managers.map((m) => (
        <option key={m.id} value={m.id}>
          {m.full_name ?? 'Unnamed'} ({m.homes} homes, {m.open_jobs} open jobs)
        </option>
      ))}
    </select>
  );
}

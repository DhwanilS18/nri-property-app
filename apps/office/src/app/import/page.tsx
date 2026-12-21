'use client';

import Link from 'next/link';
import { useState, type ChangeEvent } from 'react';
import { getSupabase } from '@/lib/supabase';
import { errorText } from '@/lib/format';

const COLUMNS = [
  'owner_name',
  'owner_email',
  'owner_phone',
  'country',
  'time_zone',
  'address_line',
  'area',
  'pincode',
  'property_type',
  'bedrooms',
  'plan',
] as const;
type Row = Partial<Record<(typeof COLUMNS)[number], string>>;
interface Result {
  row: number;
  status: 'created' | 'skipped' | 'error';
  property_id?: string;
  message?: string;
}

/** Splits CSV text into rows, honouring quoted fields with commas and quotes. */
function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((x) => x)) out.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some((x) => x)) out.push(row);
  return out;
}

/** Sprint 7: load the pilot homes from a spreadsheet saved as CSV. */
export default function Import() {
  const [rows, setRows] = useState<Row[]>([]);
  const [results, setResults] = useState<Result[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const read = async (e: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setResults(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const [header, ...body] = parseCsv(await file.text());
    const keys = header.map((h) => h.toLowerCase().replace(/\s+/g, '_'));
    const missing = ['owner_name', 'address_line'].filter((k) => !keys.includes(k));
    if (missing.length) return setError(`The first row must name the columns. Missing: ${missing.join(', ')}`);
    setRows(body.map((cells) => Object.fromEntries(keys.map((k, i) => [k, cells[i] ?? ''])) as Row));
  };

  const load = async () => {
    setBusy(true);
    setError(null);
    const { data, error: err } = await getSupabase().functions.invoke('import-homes', { body: { rows } });
    setBusy(false);
    if (err) return setError(errorText(err));
    setResults((data as { results: Result[] }).results);
  };

  const resultFor = (i: number) => results?.find((r) => r.row === i + 1);

  return (
    <>
      <h1>Import homes</h1>
      <p className="muted">
        Save the pilot sheet as CSV with these columns in the first row: {COLUMNS.join(', ')}. Owners get an account with their
        email or phone (with country code); each home starts in onboarding. Loading the same sheet twice adds nothing twice.
      </p>
      <input type="file" accept=".csv,text/csv" onChange={read} aria-label="CSV file" />
      {error && <p className="error">{error}</p>}
      {rows.length > 0 && (
        <>
          <p>
            {rows.length} homes ready.{' '}
            <button onClick={load} disabled={busy}>
              {busy ? 'Loading…' : `Load ${rows.length} homes`}
            </button>
          </p>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Owner</th>
                <th>Contact</th>
                <th>Address</th>
                <th>Plan</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const res = resultFor(i);
                return (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{r.owner_name}</td>
                    <td>{r.owner_email || r.owner_phone}</td>
                    <td>
                      {r.address_line}
                      {r.area ? `, ${r.area}` : ''}
                    </td>
                    <td>{r.plan || '–'}</td>
                    <td className={res?.status === 'error' ? 'bad' : ''}>
                      {res ? (
                        res.property_id ? (
                          <Link href={`/properties/${res.property_id}`}>{res.status === 'created' ? 'Added' : 'Already there'}</Link>
                        ) : (
                          res.message
                        )
                      ) : (
                        ''
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

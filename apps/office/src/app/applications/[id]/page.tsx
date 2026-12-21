'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, errorText, humanize } from '@/lib/format';
import { openFile } from '@/lib/files';

interface Application {
  id: string;
  status: string;
  property_id: string;
  applicant_id: string;
  rent_offered_inr: number | null;
  move_in_on: string | null;
  occupation: string | null;
  employer: string | null;
  monthly_income_inr: number | null;
  household_size: number | null;
  current_address: string | null;
  submitted_at: string | null;
  applicant: { full_name: string | null; phone: string | null; email: string | null } | null;
  property: { title: string | null; address_line: string } | null;
}
interface Screening {
  id: string;
  kind: 'id_check' | 'background_check';
  status: 'pending' | 'passed' | 'failed';
  summary: string | null;
  checked_at: string | null;
}
interface Doc {
  id: string;
  kind: string;
  storage_path: string;
}

/** One applicant: documents, screening results, shortlist, and the tenancy. */
export default function ApplicationPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [app, setApp] = useState<Application | null>(null);
  const [screenings, setScreenings] = useState<Screening[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [tenancyId, setTenancyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const { data } = await db
      .from('applications')
      .select('*, applicant:profiles!applications_applicant_id_fkey(full_name, phone, email), property:properties(title, address_line)')
      .eq('id', id)
      .single();
    const a = data as unknown as Application;
    setApp(a);
    if (!a) return;
    const [s, d, t] = await Promise.all([
      db.from('screenings').select('*').eq('application_id', id),
      db.from('documents').select('id, kind, storage_path').eq('profile_id', a.applicant_id),
      db.from('tenancies').select('id').eq('application_id', id).limit(1),
    ]);
    setScreenings((s.data as Screening[]) ?? []);
    setDocs((d.data as Doc[]) ?? []);
    setTenancyId(t.data?.[0]?.id ?? null);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn: () => PromiseLike<{ error: unknown }>) => {
    setError(null);
    const { error: err } = await fn();
    if (err) setError(errorText(err));
    else load();
  };

  const saveScreening = (kind: Screening['kind']) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await run(() =>
      getSupabase()
        .from('screenings')
        .upsert(
          {
            application_id: id,
            kind,
            status: String(f.get('status')),
            summary: String(f.get('summary') || '') || null,
            provider: 'manual',
            checked_at: new Date().toISOString(),
          },
          { onConflict: 'application_id,kind' },
        ),
    );
  };

  const createTenancy = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(null);
    const { data, error: err } = await getSupabase().rpc('create_tenancy', {
      p_application: id,
      p_rent: Number(f.get('rent')),
      p_deposit: Number(f.get('deposit')),
      p_start: String(f.get('start')),
      p_months: Number(f.get('months')),
    });
    if (err) setError(errorText(err));
    else router.push(`/tenancies/${(data as { id: string }).id}`);
  };

  if (!app) return <p>Loading…</p>;
  const idCheck = screenings.find((s) => s.kind === 'id_check');
  const bg = screenings.find((s) => s.kind === 'background_check');

  return (
    <>
      <p>
        <Link href="/tenants?filter=applicants">← Applicants</Link>
      </p>
      <h1>{app.applicant?.full_name ?? 'Applicant'}</h1>
      <p className="muted">
        For {app.property?.title ?? app.property?.address_line} · {humanize(app.status)}
      </p>
      <dl className="facts">
        <dt>Phone</dt>
        <dd>{app.applicant?.phone ?? '–'}</dd>
        <dt>Occupation</dt>
        <dd>
          {app.occupation ?? '–'}
          {app.employer ? ` at ${app.employer}` : ''}
        </dd>
        <dt>Monthly income</dt>
        <dd>{app.monthly_income_inr ? `₹${Number(app.monthly_income_inr).toLocaleString('en-IN')}` : '–'}</dd>
        <dt>Household</dt>
        <dd>{app.household_size ?? '–'}</dd>
        <dt>Rent offered</dt>
        <dd>{app.rent_offered_inr ? `₹${Number(app.rent_offered_inr).toLocaleString('en-IN')}` : '–'}</dd>
        <dt>Move-in</dt>
        <dd>{day(app.move_in_on)}</dd>
        <dt>Submitted</dt>
        <dd>{app.submitted_at ? day(app.submitted_at) : <span className="warn">Not yet</span>}</dd>
      </dl>

      <h2>Documents</h2>
      {docs.length === 0 ? (
        <p className="muted">None uploaded yet.</p>
      ) : (
        <ul className="list">
          {docs.map((d) => (
            <li key={d.id}>
              <button className="linklike" onClick={() => openFile('documents', d.storage_path).catch((e) => setError(errorText(e)))}>
                {humanize(d.kind)}
              </button>
            </li>
          ))}
        </ul>
      )}

      <h2>Screening</h2>
      <p className="muted">Record results here until the Setu and OnGrid checks are connected. Owners only ever see applicants whose ID check passed.</p>
      <div className="two">
        <ScreeningForm title="ID check" s={idCheck} onSubmit={saveScreening('id_check')} />
        <ScreeningForm title="Background check" s={bg} onSubmit={saveScreening('background_check')} />
      </div>

      {['applied', 'screening'].includes(app.status) && (
        <div className="card stack">
          <button disabled={idCheck?.status !== 'passed'} onClick={() => run(() => getSupabase().rpc('shortlist_application', { p_application: id }))}>
            Send to the owner for approval
          </button>
          {idCheck?.status !== 'passed' && <p className="muted">Needs a passed ID check first.</p>}
        </div>
      )}
      {app.status === 'shortlisted' && <p className="card">Waiting for the owner&apos;s decision.</p>}
      {app.status === 'rejected' && <p className="card">The owner turned this applicant down.</p>}

      {app.status === 'approved' &&
        (tenancyId ? (
          <p className="card">
            Approved by the owner. <Link href={`/tenancies/${tenancyId}`}>Open the tenancy</Link>
          </p>
        ) : (
          <form className="card stack" onSubmit={createTenancy}>
            <strong>Approved by the owner: draft the tenancy</strong>
            <label>
              Monthly rent (₹)
              <input name="rent" type="number" min={0} defaultValue={app.rent_offered_inr ?? ''} required />
            </label>
            <label>
              Deposit (₹)
              <input name="deposit" type="number" min={0} defaultValue={app.rent_offered_inr ? Number(app.rent_offered_inr) * 2 : ''} required />
            </label>
            <label>
              Start date
              <input name="start" type="date" defaultValue={app.move_in_on ?? ''} required />
            </label>
            <label>
              Length (months)
              <input name="months" type="number" min={1} max={60} defaultValue={11} required />
            </label>
            <button type="submit">Create tenancy</button>
          </form>
        ))}
      {error && <p className="error">{error}</p>}
    </>
  );
}

function ScreeningForm({ title, s, onSubmit }: { title: string; s?: Screening; onSubmit: (e: FormEvent<HTMLFormElement>) => void }) {
  return (
    <form className="card stack" onSubmit={onSubmit}>
      <strong>
        {title}: {s ? humanize(s.status) : 'not started'}
      </strong>
      {s?.checked_at && <span className="muted">Checked {day(s.checked_at)}</span>}
      <select name="status" defaultValue={s?.status ?? 'pending'} aria-label={`${title} result`}>
        <option value="pending">Pending</option>
        <option value="passed">Passed</option>
        <option value="failed">Failed</option>
      </select>
      <input name="summary" defaultValue={s?.summary ?? ''} placeholder="What the owner sees, e.g. Aadhaar verified" />
      <button type="submit">Save</button>
    </form>
  );
}

'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { getSupabase } from '@/lib/supabase';
import { day, errorText, humanize } from '@/lib/format';
import { ext, openFile, uploadToBucket } from '@/lib/files';

interface Tenancy {
  id: string;
  property_id: string;
  tenant_id: string;
  status: string;
  rent_inr: number;
  deposit_inr: number;
  start_on: string;
  end_on: string;
  agreement_signed_at: string | null;
  stamp_duty_inr: number | null;
  stamp_paid_at: string | null;
  police_registered_at: string | null;
  keys_handed_over_at: string | null;
  notice_given_on: string | null;
  tenant: { full_name: string | null; phone: string | null } | null;
  property: { title: string | null; address_line: string; owner_id: string; manager_id: string | null } | null;
}
interface Doc {
  id: string;
  kind: string;
  title: string | null;
  storage_path: string;
  created_at: string;
}
interface Signature {
  id: string;
  document_id: string;
  signer_id: string;
  status: string;
  method: string | null;
  signed_at: string | null;
  signer: { full_name: string | null } | null;
}

/** A4 for one tenancy: agreement and signatures, stamp duty, police registration, keys. */
export default function TenancyPage() {
  const { id } = useParams<{ id: string }>();
  const [t, setT] = useState<Tenancy | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [sigs, setSigs] = useState<Signature[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const [tt, d] = await Promise.all([
      db
        .from('tenancies')
        .select('*, tenant:profiles!tenancies_tenant_id_fkey(full_name, phone), property:properties(title, address_line, owner_id, manager_id)')
        .eq('id', id)
        .single(),
      db.from('documents').select('id, kind, title, storage_path, created_at').eq('tenancy_id', id).order('created_at', { ascending: false }),
    ]);
    setT(tt.data as unknown as Tenancy);
    const list = (d.data as Doc[]) ?? [];
    setDocs(list);
    const agreementIds = list.filter((x) => x.kind === 'rent_agreement').map((x) => x.id);
    if (agreementIds.length) {
      const { data } = await db
        .from('signatures')
        .select('id, document_id, signer_id, status, method, signed_at, signer:profiles!signatures_signer_id_fkey(full_name)')
        .in('document_id', agreementIds);
      setSigs((data as unknown as Signature[]) ?? []);
    } else setSigs([]);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const check = <T,>(r: { error: unknown; data?: unknown }): T => {
    if (r.error) throw r.error;
    return r.data as T;
  };

  const uploadDoc = (kind: 'rent_agreement' | 'police_registration') => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !t) return;
    run(async () => {
      const db = getSupabase();
      const path = await uploadToBucket('documents', `${t.property_id}/tenancies/${t.id}/${kind}-${Date.now()}.${ext(file.name)}`, file);
      const doc = check<{ id: string }>(
        await db
          .from('documents')
          .insert({ property_id: t.property_id, tenancy_id: t.id, kind, title: kind === 'rent_agreement' ? 'Rent agreement' : 'Police registration receipt', storage_path: path })
          .select('id')
          .single(),
      );
      if (kind === 'rent_agreement') {
        check(await db.rpc('request_signatures', { p_document: doc.id, p_signers: [t.property!.owner_id, t.tenant_id] }));
      } else {
        check(await db.from('tenancies').update({ police_registered_at: new Date().toISOString() }).eq('id', t.id));
      }
    });
  };

  const saveStamp = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const amount = Number(new FormData(e.currentTarget).get('amount'));
    run(async () =>
      check(await getSupabase().from('tenancies').update({ stamp_duty_inr: amount, stamp_paid_at: new Date().toISOString() }).eq('id', id)),
    );
  };

  const recordPaper = (s: Signature) =>
    run(async () => check(await getSupabase().rpc('record_signature', { p_document: s.document_id, p_signer: s.signer_id, p_method: 'paper' })));

  const handOverKeys = () =>
    run(async () =>
      check(await getSupabase().from('tenancies').update({ keys_handed_over_at: new Date().toISOString(), status: 'active' }).eq('id', id)),
    );

  if (!t) return <p>Loading…</p>;
  const agreement = docs.find((d) => d.kind === 'rent_agreement');
  const police = docs.find((d) => d.kind === 'police_registration');
  const agreementSigs = sigs.filter((s) => s.document_id === agreement?.id);

  return (
    <>
      <p>
        <Link href="/compliance">← Compliance</Link>
      </p>
      <h1>
        {t.tenant?.full_name ?? 'Tenant'} at {t.property?.title ?? t.property?.address_line}
      </h1>
      <p className="muted">
        {humanize(t.status)} · ₹{Number(t.rent_inr).toLocaleString('en-IN')} a month · deposit ₹{Number(t.deposit_inr).toLocaleString('en-IN')} ·{' '}
        {day(t.start_on)} to {day(t.end_on)}
      </p>

      <ol className="steps">
        <li className={t.agreement_signed_at ? 'done' : ''}>
          <strong>Agreement signed by owner and tenant</strong>
          {agreement ? (
            <div className="stack">
              <button className="linklike" onClick={() => openFile('documents', agreement.storage_path).catch((e) => setError(errorText(e)))}>
                Open agreement
              </button>
              {agreementSigs.map((s) => (
                <div key={s.id} className="bar">
                  <span>
                    {s.signer?.full_name ?? 'Signer'}: {s.status === 'signed' ? `signed ${day(s.signed_at)} (${humanize(s.method)})` : 'waiting'}
                  </span>
                  {s.status !== 'signed' && (
                    <button className="secondary" disabled={busy} onClick={() => recordPaper(s)}>
                      Signed on paper
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <label className="muted">
              Upload the agreement (PDF). The owner and the tenant are asked to sign it.
              <input type="file" accept="application/pdf" onChange={uploadDoc('rent_agreement')} disabled={busy} />
            </label>
          )}
        </li>
        <li className={t.stamp_paid_at ? 'done' : ''}>
          <strong>Stamp duty paid</strong>
          {t.stamp_paid_at ? (
            <span className="muted">
              {' '}
              ₹{Number(t.stamp_duty_inr ?? 0).toLocaleString('en-IN')} on {day(t.stamp_paid_at)}
            </span>
          ) : (
            <form className="inline-form" onSubmit={saveStamp}>
              <input name="amount" type="number" min={0} placeholder="Amount ₹" required className="short" />
              <button type="submit" disabled={busy}>
                Record payment
              </button>
            </form>
          )}
        </li>
        <li className={t.police_registered_at ? 'done' : ''}>
          <strong>Police tenant registration</strong>
          {t.police_registered_at ? (
            <span className="muted">
              {' '}
              recorded {day(t.police_registered_at)}{' '}
              {police && (
                <button className="linklike" onClick={() => openFile('documents', police.storage_path).catch((e) => setError(errorText(e)))}>
                  receipt
                </button>
              )}
            </span>
          ) : (
            <label className="muted">
              Upload the receipt from the police portal
              <input type="file" accept="application/pdf,image/*" onChange={uploadDoc('police_registration')} disabled={busy} />
            </label>
          )}
        </li>
        <li className={t.keys_handed_over_at ? 'done' : ''}>
          <strong>Keys handed over</strong>
          {t.keys_handed_over_at ? (
            <span className="muted"> on {day(t.keys_handed_over_at)}</span>
          ) : (
            <div>
              <button disabled={busy || !t.agreement_signed_at || !t.police_registered_at} onClick={handOverKeys}>
                Keys handed over: start the tenancy
              </button>
              {(!t.agreement_signed_at || !t.police_registered_at) && (
                <p className="muted">Allowed once the agreement is signed and police registration is recorded.</p>
              )}
            </div>
          )}
        </li>
      </ol>
      {t.keys_handed_over_at && <Moves tenancyId={id} t={t} />}
      {error && <p className="error">{error}</p>}
    </>
  );
}

interface MoveJob {
  id: string;
  type: 'move_in' | 'move_out';
  status: string;
  due_on: string;
}
interface Settlement {
  deposit_inr: number;
  approved_inr: number;
  pending_inr: number;
  refund_inr: number;
}

/** O8, office side: book the move-in and move-out visits, record notice, end the tenancy. */
function Moves({ tenancyId, t }: { tenancyId: string; t: Tenancy }) {
  const [jobs, setJobs] = useState<MoveJob[]>([]);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const [j, st] = await Promise.all([
      db.from('jobs').select('id, type, status, due_on').eq('tenancy_id', tenancyId).in('type', ['move_in', 'move_out']).order('due_on'),
      db.from('deposit_settlement').select('*').eq('tenancy_id', tenancyId).single(),
    ]);
    setJobs((j.data as MoveJob[]) ?? []);
    setSettlement(st.data as Settlement);
  }, [tenancyId]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn: () => PromiseLike<{ error: unknown }>) => {
    setMsg(null);
    const { error } = await fn();
    if (error) setMsg(errorText(error));
    load();
  };
  const db = getSupabase();
  const book = (type: 'move_in' | 'move_out', due: string) =>
    act(() =>
      db.from('jobs').insert({ property_id: t.property_id, tenancy_id: tenancyId, type, due_on: due, assignee_id: t.property?.manager_id ?? null }),
    );
  const moveIn = jobs.find((j) => j.type === 'move_in');
  const moveOut = jobs.find((j) => j.type === 'move_out');

  return (
    <section>
      <h2>Move-in, notice and move-out</h2>
      <ul className="steps">
        <li className={moveIn?.status === 'done' ? 'done' : ''}>
          <strong>Move-in report</strong>{' '}
          {moveIn ? (
            <span className="muted">{humanize(moveIn.status)}, due {day(moveIn.due_on)}</span>
          ) : (
            <button onClick={() => book('move_in', new Date().toISOString().slice(0, 10))}>Book move-in inspection</button>
          )}
        </li>
        <li className={t.notice_given_on ? 'done' : ''}>
          <strong>Notice</strong>{' '}
          {t.notice_given_on ? (
            <span className="muted">given on {day(t.notice_given_on)}</span>
          ) : (
            <form
              style={{ display: 'inline' }}
              onSubmit={(e) => {
                e.preventDefault();
                const on = String(new FormData(e.currentTarget).get('on'));
                act(() => db.from('tenancies').update({ notice_given_on: on, status: 'notice' }).eq('id', tenancyId));
              }}
            >
              <input type="date" name="on" required aria-label="Notice date" /> <button type="submit">Record notice</button>
            </form>
          )}
        </li>
        <li className={moveOut?.status === 'done' ? 'done' : ''}>
          <strong>Move-out report and deductions</strong>{' '}
          {moveOut ? (
            <span className="muted">{humanize(moveOut.status)}, due {day(moveOut.due_on)}</span>
          ) : (
            <button onClick={() => book('move_out', t.end_on)}>Book move-out inspection for {day(t.end_on)}</button>
          )}
          {settlement && moveOut?.status === 'done' && (
            <p>
              Deposit ₹{Number(settlement.deposit_inr).toLocaleString('en-IN')} · deducted ₹
              {Number(settlement.approved_inr).toLocaleString('en-IN')}
              {settlement.pending_inr > 0 ? ` · ₹${Number(settlement.pending_inr).toLocaleString('en-IN')} waiting for the owner` : ''} ·{' '}
              <strong>return ₹{Number(settlement.refund_inr).toLocaleString('en-IN')}</strong>
            </p>
          )}
        </li>
        <li className={t.status === 'ended' ? 'done' : ''}>
          <strong>End the tenancy</strong>{' '}
          {t.status === 'ended' ? (
            <span className="muted">Ended</span>
          ) : (
            <button
              disabled={moveOut?.status !== 'done' || (settlement?.pending_inr ?? 0) > 0}
              onClick={() => {
                if (window.confirm('End this tenancy? Rent stops being tracked.'))
                  act(() => db.from('tenancies').update({ status: 'ended' }).eq('id', tenancyId));
              }}
            >
              End tenancy
            </button>
          )}
        </li>
      </ul>
      {msg && <p className="error">{msg}</p>}
    </section>
  );
}

'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { getSupabase } from '@/lib/supabase';
import { errorText, humanize } from '@/lib/format';

interface Vendor {
  id: string;
  name: string;
  trade: string;
  phone: string;
  rating: number | null;
  active: boolean;
}
interface Rate {
  id: string;
  trade: string;
  item: string;
  unit: string;
  rate_inr: number;
  active: boolean;
}

const TRADES = ['plumber', 'electrician', 'carpenter', 'painter', 'cleaner', 'appliance', 'pest_control', 'other'];

/** A2: vendors and the fixed rate card every quote is built from. */
export default function Vendors() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [rates, setRates] = useState<Rate[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    const db = getSupabase();
    db.from('vendors').select('*').order('trade').order('name').then(({ data }) => setVendors((data as Vendor[]) ?? []));
    db.from('rate_card').select('*').order('trade').order('item').then(({ data }) => setRates((data as Rate[]) ?? []));
  }, []);
  useEffect(load, [load]);

  const run = async (p: PromiseLike<{ error: unknown }>) => {
    setError(null);
    const { error: err } = await p;
    if (err) setError(errorText(err));
    else load();
    return !err;
  };

  return (
    <>
      <h1>Vendors and rate card</h1>
      {error && <p className="error">{error}</p>}

      <h2>Vendors</h2>
      <AddVendor onAdd={(v) => run(getSupabase().from('vendors').insert(v))} />
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Trade</th>
            <th>WhatsApp</th>
            <th>Rating</th>
            <th>Active</th>
          </tr>
        </thead>
        <tbody>
          {vendors.map((v) => (
            <tr key={v.id} className={v.active ? '' : 'muted'}>
              <td>{v.name}</td>
              <td>{humanize(v.trade)}</td>
              <td>{v.phone}</td>
              <td>
                <select
                  aria-label="Rating"
                  value={v.rating ?? ''}
                  onChange={(e) =>
                    run(getSupabase().from('vendors').update({ rating: e.target.value ? Number(e.target.value) : null }).eq('id', v.id))
                  }
                >
                  <option value="">–</option>
                  {[5, 4.5, 4, 3.5, 3, 2.5, 2, 1].map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label="Active"
                  checked={v.active}
                  onChange={(e) => run(getSupabase().from('vendors').update({ active: e.target.checked }).eq('id', v.id))}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Rate card</h2>
      <p className="muted">Field managers build every quote from these fixed rates, so owners see the same price for the same job.</p>
      <AddRate onAdd={(r) => run(getSupabase().from('rate_card').insert(r))} />
      <table>
        <thead>
          <tr>
            <th>Trade</th>
            <th>Item</th>
            <th>Unit</th>
            <th>Rate (₹)</th>
            <th>Active</th>
          </tr>
        </thead>
        <tbody>
          {rates.map((r) => (
            <tr key={r.id} className={r.active ? '' : 'muted'}>
              <td>{humanize(r.trade)}</td>
              <td>{r.item}</td>
              <td>{r.unit}</td>
              <td>
                <input
                  className="num"
                  type="number"
                  min={0}
                  defaultValue={r.rate_inr}
                  aria-label={`Rate for ${r.item}`}
                  onBlur={(e) => {
                    const v = Number(e.target.value);
                    if (v !== Number(r.rate_inr)) run(getSupabase().from('rate_card').update({ rate_inr: v }).eq('id', r.id));
                  }}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label="Active"
                  checked={r.active}
                  onChange={(e) => run(getSupabase().from('rate_card').update({ active: e.target.checked }).eq('id', r.id))}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function AddVendor({ onAdd }: { onAdd: (v: Omit<Vendor, 'id' | 'rating' | 'active'>) => Promise<boolean> }) {
  const [name, setName] = useState('');
  const [trade, setTrade] = useState(TRADES[0]);
  const [phone, setPhone] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await onAdd({ name: name.trim(), trade, phone: phone.trim() })) {
      setName('');
      setPhone('');
    }
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <input placeholder="Vendor name" value={name} onChange={(e) => setName(e.target.value)} required />
      <TradeSelect value={trade} onChange={setTrade} />
      <input placeholder="WhatsApp number" value={phone} onChange={(e) => setPhone(e.target.value)} required />
      <button type="submit">Add vendor</button>
    </form>
  );
}

function AddRate({ onAdd }: { onAdd: (r: Omit<Rate, 'id' | 'active'>) => Promise<boolean> }) {
  const [trade, setTrade] = useState(TRADES[0]);
  const [item, setItem] = useState('');
  const [unit, setUnit] = useState('job');
  const [rate, setRate] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await onAdd({ trade, item: item.trim(), unit: unit.trim() || 'job', rate_inr: Number(rate) })) {
      setItem('');
      setRate('');
    }
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <TradeSelect value={trade} onChange={setTrade} />
      <input placeholder="Item, e.g. Replace tap cartridge" value={item} onChange={(e) => setItem(e.target.value)} required />
      <input placeholder="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} className="short" />
      <input placeholder="Rate ₹" type="number" min={0} value={rate} onChange={(e) => setRate(e.target.value)} required className="short" />
      <button type="submit">Add rate</button>
    </form>
  );
}

function TradeSelect({ value, onChange }: { value: string; onChange: (t: string) => void }) {
  return (
    <select aria-label="Trade" value={value} onChange={(e) => onChange(e.target.value)}>
      {TRADES.map((t) => (
        <option key={t} value={t}>
          {humanize(t)}
        </option>
      ))}
    </select>
  );
}
